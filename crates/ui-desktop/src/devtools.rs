use std::{
   cell::RefCell,
   ffi::OsStr,
   os::windows::ffi::OsStrExt,
   sync::atomic::{AtomicIsize, Ordering},
   thread,
};

use webview2_com::{
   CreateCoreWebView2ControllerCompletedHandler,
   CreateCoreWebView2EnvironmentCompletedHandler,
   Microsoft::Web::WebView2::Win32::{
      CreateCoreWebView2EnvironmentWithOptions,
      ICoreWebView2,
      ICoreWebView2Controller,
   },
};
use windows::{
   Win32::{
      Foundation::{E_POINTER, HINSTANCE, HWND, LPARAM, LRESULT, RECT, WPARAM},
      System::{
         Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize},
         LibraryLoader::GetModuleHandleW,
      },
      UI::WindowsAndMessaging::{
         CW_USEDEFAULT, CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW,
         GetClientRect, GetMessageW, IsWindow, MSG, PostMessageW, PostQuitMessage, RegisterClassW,
         SW_RESTORE, SW_SHOW, SetForegroundWindow, ShowWindow, TranslateMessage, WM_APP,
         WM_DESTROY, WM_SIZE, WNDCLASSW, WS_OVERLAPPEDWINDOW,
      },
   },
   core::{PCWSTR, w},
};

const STARTING: isize = 1;
const SHOW_INSPECTOR: u32 = WM_APP + 0x185;
static WINDOW: AtomicIsize = AtomicIsize::new(0);

struct View {
   controller: ICoreWebView2Controller,
   web: ICoreWebView2,
}

thread_local! {
   static VIEW: RefCell<Option<View>> = const { RefCell::new(None) };
}

fn wide(text: &OsStr) -> Vec<u16> {
   text.encode_wide().chain([0]).collect()
}

pub fn open(url: String) {
   match WINDOW.compare_exchange(0, STARTING, Ordering::AcqRel, Ordering::Acquire) {
      Ok(_) => {},
      Err(STARTING) => return,
      Err(handle) => {
         // SAFETY: posts an application message without pointers to our inspector window.
         let _ = unsafe {
            PostMessageW(Some(HWND(handle as *mut _)), SHOW_INSPECTOR, WPARAM(0), LPARAM(0))
         };
         return;
      },
   }

   let fallback = url.clone();
   if thread::Builder::new()
      .name("vyperia-devtools".to_owned())
      .spawn(move || {
         let result = run(&url);
         WINDOW.store(0, Ordering::Release);
         if let Err(err) = result {
            log::warn!("DevTools window could not start: {err}");
            crate::open_devtools_page(&url);
         }
      })
      .is_err()
   {
      WINDOW.store(0, Ordering::Release);
      crate::open_devtools_page(&fallback);
   }
}

struct Apartment;
impl Drop for Apartment {
   fn drop(&mut self) {
      // SAFETY: pairs with CoInitializeEx on this thread after all COM objects are released.
      unsafe { CoUninitialize() };
   }
}

struct Frame(HWND);
impl Drop for Frame {
   fn drop(&mut self) {
      // SAFETY: the frame belongs to this thread and may already have been closed.
      unsafe {
         if IsWindow(Some(self.0)).as_bool() {
            let _ = DestroyWindow(self.0);
         }
      }
   }
}

fn run(url: &str) -> Result<(), Box<dyn std::error::Error>> {
   let data = std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA is unset")?;
   let dir = std::path::PathBuf::from(data).join("Vyperia Sunbird").join("WebView2");
   let dir = wide(dir.as_os_str());
   let url = wide(OsStr::new(url));

   // SAFETY: this dedicated UI thread owns the window and every COM interface it creates.
   unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()? };
   let _com = Apartment;
   let frame = make_frame()?;
   let handle = frame.0.0 as isize;
   let (send, recv) = std::sync::mpsc::channel();
   CreateCoreWebView2EnvironmentCompletedHandler::wait_for_async_operation(
      Box::new(move |ready| {
         // SAFETY: WebView2 uses the installed runtime and an isolated user data directory.
         unsafe {
            CreateCoreWebView2EnvironmentWithOptions(
               PCWSTR::null(),
               PCWSTR(dir.as_ptr()),
               None,
               &ready,
            )
         }
         .map_err(webview2_com::Error::from)
      }),
      Box::new(move |result, environment| {
         result?;
         let _ = send.send(environment);
         Ok(())
      }),
   )?;
   let env = recv.recv()?.ok_or_else(|| windows::core::Error::from_hresult(E_POINTER))?;
   let (send, recv) = std::sync::mpsc::channel();
   CreateCoreWebView2ControllerCompletedHandler::wait_for_async_operation(
      Box::new(move |ready| {
         // SAFETY: handle is our live HWND on the current apartment thread.
         unsafe { env.CreateCoreWebView2Controller(HWND(handle as *mut _), &ready) }
            .map_err(webview2_com::Error::from)
      }),
      Box::new(move |result, controller| {
         result?;
         let _ = send.send(controller);
         Ok(())
      }),
   )?;
   let controller = recv.recv()?.ok_or_else(|| windows::core::Error::from_hresult(E_POINTER))?;

   // SAFETY: all WebView2 calls and window access stay on this apartment thread.
   unsafe {
      let web = controller.CoreWebView2()?;
      let settings = web.Settings()?;
      settings.SetAreDevToolsEnabled(true)?;
      settings.SetIsWebMessageEnabled(false)?;
      settings.SetAreHostObjectsAllowed(false)?;
      controller.SetIsVisible(true)?;
      web.Navigate(PCWSTR(url.as_ptr()))?;
      VIEW.set(Some(View { controller, web }));
      fit(frame.0);
      let _ = ShowWindow(frame.0, SW_SHOW);
      WINDOW.store(handle, Ordering::Release);
      show_inspector(frame.0);

      let mut msg = MSG::default();
      while GetMessageW(&raw mut msg, None, 0, 0).0 > 0 {
         let _ = TranslateMessage(&raw const msg);
         DispatchMessageW(&raw const msg);
      }
   }
   close_view();
   Ok(())
}

fn make_frame() -> windows::core::Result<Frame> {
   // SAFETY: our static strings and window procedure outlive the class and its window.
   unsafe {
      let instance = HINSTANCE(GetModuleHandleW(None)?.0);
      let class = w!("VyperiaSunbirdDevTools");
      let settings = WNDCLASSW {
         hInstance: instance,
         lpszClassName: class,
         lpfnWndProc: Some(window_proc),
         ..Default::default()
      };
      RegisterClassW(&raw const settings);
      CreateWindowExW(
         Default::default(),
         class,
         w!("Vyperia Sunbird DevTools"),
         WS_OVERLAPPEDWINDOW,
         CW_USEDEFAULT,
         CW_USEDEFAULT,
         1190,
         790,
         None,
         None,
         Some(instance),
         None,
      )
      .map(Frame)
   }
}

fn fit(hwnd: HWND) {
   let Some(controller) = VIEW.with_borrow(|slot| slot.as_ref().map(|view| view.controller.clone())) else {
      return;
   };
   let mut bounds = RECT::default();
   // SAFETY: all calls use the live parent window and its UI-thread controller.
   unsafe {
      if GetClientRect(hwnd, &raw mut bounds).is_ok() {
         let _ = controller.SetBounds(bounds);
      }
   }
}

fn show_inspector(hwnd: HWND) {
   // SAFETY: HWND belongs to this apartment, as does the active WebView2.
   unsafe {
      let _ = ShowWindow(hwnd, SW_RESTORE);
      let _ = SetForegroundWindow(hwnd);
      if let Some(web) = VIEW.with_borrow(|slot| slot.as_ref().map(|view| view.web.clone()))
         && let Err(err) = web.OpenDevToolsWindow()
      {
         log::warn!("WebView2 DevTools: {err}");
      }
   }
}

fn close_view() {
   if let Some(view) = VIEW.take() {
      // SAFETY: the controller is closed on the thread that created it.
      let _ = unsafe { view.controller.Close() };
   }
}

unsafe extern "system" fn window_proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
   match message {
      WM_SIZE => fit(hwnd),
      SHOW_INSPECTOR => show_inspector(hwnd),
      WM_DESTROY => {
         close_view();
         // SAFETY: quits this inspector thread's message loop.
         unsafe { PostQuitMessage(0) };
      },
      // SAFETY: the system passes these arguments to the registered procedure.
      _ => return unsafe { DefWindowProcW(hwnd, message, wparam, lparam) },
   }
   LRESULT(0)
}
