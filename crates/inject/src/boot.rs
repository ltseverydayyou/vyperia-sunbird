use std::{cell::RefCell, ptr::null_mut, sync::mpsc::{self, Receiver, Sender}, thread, time::Duration};
use windows_sys::Win32::{
   Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
   Graphics::Gdi::*,
   System::LibraryLoader::GetModuleHandleW,
   UI::{WindowsAndMessaging::*, Input::KeyboardAndMouse::{EnableWindow, SetFocus}, Controls::{DRAWITEMSTRUCT, ODS_DISABLED, ODS_FOCUS, ODS_SELECTED}},
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Choice { Stay, Update, Cancel }

#[derive(Clone)]
pub struct Versions {
   pub sunbird: String,
   pub remote: String,
   pub current: String,
   pub latest: String,
   pub note: String,
   pub can_stay: bool,
   pub can_update: bool,
}

enum Message {
   Versions(Versions),
   Phase(String, Option<u32>),
   Choose,
   Finish,
}

pub struct Boot {
   tx: Sender<Message>,
   rx: Receiver<Choice>,
   worker: Option<thread::JoinHandle<()>>,
}

impl Boot {
   pub fn new() -> Self {
      let (tx, incoming) = mpsc::channel();
      let (outgoing, rx) = mpsc::channel();
      let worker = thread::spawn(move || run(incoming, outgoing));
      Self { tx, rx, worker: Some(worker) }
   }

   pub fn versions(&self, versions: Versions) {
      let _ = self.tx.send(Message::Versions(versions));
   }

   pub fn phase(&self, text: impl Into<String>, progress: Option<u32>) {
      let _ = self.tx.send(Message::Phase(text.into(), progress));
   }

   pub fn choose(&self) -> Choice {
      if self.tx.send(Message::Choose).is_err() { return Choice::Cancel; }
      self.rx.recv().unwrap_or(Choice::Cancel)
   }
}

impl Drop for Boot {
   fn drop(&mut self) {
      let _ = self.tx.send(Message::Finish);
      if let Some(worker) = self.worker.take() { let _ = worker.join(); }
   }
}

#[link(name = "dwmapi")]
unsafe extern "system" {
   fn DwmSetWindowAttribute(hwnd: HWND, attribute: u32, value: *const std::ffi::c_void, size: u32) -> i32;
}

const WIDTH: i32 = 580;
const HEIGHT: i32 = 400;
const STAY: usize = 101;
const UPDATE: usize = 102;
const CANCEL: usize = 2;
const BG: u32 = 0x001d1917;
const PANEL: u32 = 0x002b2522;
const YELLOW: u32 = 0x0032b2f0;
const WHITE: u32 = 0x00f6f2ef;
const MUTED: u32 = 0x00b7ada6;

struct State {
   versions: Option<Versions>,
   phase: String,
   progress: Option<u32>,
   choosing: bool,
   tick: i32,
   answer: Sender<Choice>,
}

thread_local! { static STATE: RefCell<Option<State>> = const { RefCell::new(None) }; }

fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain([0]).collect() }

fn rect(x: i32, y: i32, w: i32, h: i32) -> RECT {
   RECT { left:x, top:y, right:x+w, bottom:y+h }
}

unsafe fn fill(dc: HDC, area: RECT, color: u32) {
   unsafe {
      let brush = CreateSolidBrush(color);
      FillRect(dc, &area, brush);
      DeleteObject(brush);
   }
}

unsafe fn rounded(dc: HDC, area: RECT, color: u32, radius: i32) {
   unsafe {
      let brush = CreateSolidBrush(color);
      let old_brush = SelectObject(dc, brush);
      let old_pen = SelectObject(dc, GetStockObject(NULL_PEN));
      RoundRect(dc, area.left, area.top, area.right, area.bottom, radius, radius);
      SelectObject(dc, old_pen);
      SelectObject(dc, old_brush);
      DeleteObject(brush);
   }
}

unsafe fn label(dc: HDC, text: &str, mut area: RECT, size: i32, bold: bool, color: u32, flags: u32) {
   unsafe {
      let name = wide("Segoe UI");
      let font = CreateFontW(-size,0,0,0,if bold { 600 } else { 400 },0,0,0,1,0,0,5,0,name.as_ptr());
      let old = SelectObject(dc,font);
      SetBkMode(dc, TRANSPARENT as i32);
      SetTextColor(dc,color);
      let s = wide(text);
      DrawTextW(dc,s.as_ptr(),-1,&mut area,flags | DT_NOPREFIX);
      SelectObject(dc,old);
      DeleteObject(font);
   }
}

unsafe fn paint(hwnd: HWND) {
   unsafe {
      let mut ps: PAINTSTRUCT = std::mem::zeroed();
      let dc = BeginPaint(hwnd,&mut ps);
      let mem = CreateCompatibleDC(dc);
      let bitmap = CreateCompatibleBitmap(dc, WIDTH, HEIGHT);
      let old = SelectObject(mem,bitmap);
      fill(mem,rect(0,0,WIDTH,HEIGHT),BG);
      let instance = GetModuleHandleW(std::ptr::null());
      let icon = LoadImageW(instance,1usize as *const u16,IMAGE_ICON,56,56,LR_SHARED);
      if !icon.is_null() { DrawIconEx(mem,28,24,icon,56,56,0,null_mut(),DI_NORMAL); }
      label(mem,"Vyperia Sunbird",rect(99,25,440,36),26,true,WHITE,DT_SINGLELINE);
      label(mem,"Windows installer & launcher",rect(100,62,440,24),14,false,MUTED,DT_SINGLELINE);
      STATE.with(|slot| {
         let state = slot.borrow();
         let Some(state) = state.as_ref() else { return };
         if let Some(v) = &state.versions {
            rounded(mem,rect(28,100,254,116),PANEL,12);
            rounded(mem,rect(298,100,254,116),PANEL,12);
            label(mem,"SUNBIRD RUNTIME",rect(43,111,200,20),12,true,MUTED,DT_SINGLELINE);
            label(mem,&format!("Installed  {}",v.sunbird),rect(43,134,246,30),13,true,WHITE,DT_SINGLELINE|DT_END_ELLIPSIS);
            label(mem,&format!("Latest  {}",v.remote),rect(43,169,246,29),13,false,MUTED,DT_SINGLELINE|DT_END_ELLIPSIS);
            label(mem,"DISCORD PHOENIX",rect(307,111,230,20),12,true,MUTED,DT_SINGLELINE);
            label(mem,&format!("Installed  {}",v.current),rect(307,134,230,30),15,true,WHITE,DT_SINGLELINE|DT_END_ELLIPSIS);
            label(mem,&format!("Latest  {}",v.latest),rect(307,169,230,29),13,false,MUTED,DT_SINGLELINE|DT_END_ELLIPSIS);
            label(mem,&v.note,rect(29,230,520,57),14,false,WHITE,DT_WORDBREAK);
         } else {
            label(mem,"Checking your installation",rect(28,119,520,35),20,true,WHITE,DT_SINGLELINE);
            label(mem,"Reading the release and Phoenix update feeds.",rect(28,157,520,40),14,false,MUTED,DT_WORDBREAK);
         }
         if state.choosing {
            label(mem,"Your account and plugin data will be kept.",rect(29,292,520,22),13,false,MUTED,DT_SINGLELINE);
         } else {
            label(mem,&state.phase,rect(29,292,520,34),15,true,WHITE,DT_SINGLELINE|DT_END_ELLIPSIS);
            fill(mem,rect(28,335,524,6),PANEL);
            if let Some(p) = state.progress {
               fill(mem,rect(28,335,524*(p.min(100) as i32)/100,6),YELLOW);
            } else {
               let left = state.tick % 624 - 100;
               let x = left.max(0);
               let right = (left+100).min(524);
               if right>x { fill(mem,rect(28+x,335,right-x,6),YELLOW); }
            }
         }
         label(mem,"VYPERIA  /  PHOENIX",rect(29,370,520,18),11,true,MUTED,DT_SINGLELINE);
      });
      BitBlt(dc,0,0,WIDTH,HEIGHT,mem,0,0,SRCCOPY);
      SelectObject(mem,old);
      DeleteObject(bitmap);
      DeleteDC(mem);
      EndPaint(hwnd,&ps);
   }
}

unsafe extern "system" fn wnd(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
   unsafe {
      match msg {
         WM_PAINT => { paint(hwnd); 0 }
         WM_ERASEBKGND => 1,
         WM_COMMAND => {
            let id = wp & 0xffff;
            STATE.with(|slot| {
               if let Some(s) = slot.borrow_mut().as_mut() {
                  if !s.choosing { return; }
                  let choice = match id {
                     STAY if s.versions.as_ref().is_some_and(|v| v.can_stay) => Choice::Stay,
                     UPDATE if s.versions.as_ref().is_some_and(|v| v.can_update) => Choice::Update,
                     CANCEL => Choice::Cancel,
                     _ => return,
                  };
                  s.choosing=false;
                  let _=s.answer.send(choice);
               }
            });
            0
         }
         WM_DRAWITEM => {
            let item = &*(lp as *const DRAWITEMSTRUCT);
            let area=item.rcItem;
            let disabled = item.itemState & ODS_DISABLED != 0;
            let selected = item.itemState & ODS_SELECTED != 0;
            let primary = item.CtlID as usize == UPDATE;
            let color = if disabled { PANEL } else if primary { if selected {0x002796c9} else {YELLOW} } else if selected {0x00483d37} else {0x00352e2a};
            fill(item.hDC,area,BG);
            rounded(item.hDC,area,color,10);
            let mut buf=[0u16;80];
            let len=GetWindowTextW(item.hwndItem,buf.as_mut_ptr(),buf.len() as i32);
            label(item.hDC,&String::from_utf16_lossy(&buf[..len.max(0) as usize]),area,14,true,if disabled { MUTED } else if primary { BG } else {WHITE},DT_CENTER|DT_VCENTER|DT_SINGLELINE);
            if item.itemState & ODS_FOCUS != 0 { DrawFocusRect(item.hDC,&area); }
            1
         }
         WM_CLOSE => {
            STATE.with(|slot| {
               if let Some(s) = slot.borrow_mut().as_mut() {
                  if s.choosing { s.choosing=false; let _=s.answer.send(Choice::Cancel); }
               }
            });
            // Do not interrupt an active verified download or file swap.
            0
         }
         WM_DESTROY => { PostQuitMessage(0); 0 }
         _ => DefWindowProcW(hwnd,msg,wp,lp),
      }
   }
}

fn run(incoming: Receiver<Message>, answer: Sender<Choice>) {
   unsafe {
      let instance=GetModuleHandleW(std::ptr::null());
      let class=wide("VyperiaSunbirdBoot");
      let mut wc: WNDCLASSW=std::mem::zeroed();
      wc.lpfnWndProc=Some(wnd);
      wc.hInstance=instance;
      wc.hCursor=LoadCursorW(null_mut(),IDC_ARROW);
      wc.hIcon=LoadIconW(instance,1usize as *const u16);
      wc.lpszClassName=class.as_ptr();
      if RegisterClassW(&wc)==0 { return; }
      let style=WS_CAPTION|WS_SYSMENU|WS_MINIMIZEBOX;
      let mut area=rect(0,0,WIDTH,HEIGHT);
      AdjustWindowRect(&mut area,style,0);
      let w=area.right-area.left; let h=area.bottom-area.top;
      let x=(GetSystemMetrics(SM_CXSCREEN)-w)/2;
      let y=(GetSystemMetrics(SM_CYSCREEN)-h)/2;
      let hwnd=CreateWindowExW(0,class.as_ptr(),wide("Vyperia Sunbird").as_ptr(),style,x,y,w,h,null_mut(),null_mut(),instance,null_mut());
      if hwnd.is_null() { return; }
      let dark: i32 = 1;
      let _ = DwmSetWindowAttribute(hwnd,20,(&raw const dark).cast(),4);
      let buttons = [(CANCEL,"Cancel",28,100),(STAY,"Stay",322,106),(UPDATE,"Update",438,114)].map(|(id,text,x,w)| {
         CreateWindowExW(0,wide("BUTTON").as_ptr(),wide(text).as_ptr(),WS_CHILD|WS_TABSTOP|BS_OWNERDRAW as u32,x,322,w,36,hwnd,id as *mut _,instance,null_mut())
      });
      STATE.with(|s| *s.borrow_mut()=Some(State{versions:None,phase:"Starting Sunbird...".into(),progress:None,choosing:false,tick:0,answer}));
      ShowWindow(hwnd,SW_SHOW);
      let mut msg:MSG=std::mem::zeroed();
      let mut last_choosing=false;
      loop {
         let mut quit=false;
         let mut dirty=false;
         loop {
            match incoming.try_recv() {
               Ok(Message::Finish)|Err(mpsc::TryRecvError::Disconnected)=>{quit=true;break;}
               Ok(Message::Versions(v))=>{dirty=true;STATE.with(|s|s.borrow_mut().as_mut().unwrap().versions=Some(v));}
               Ok(Message::Phase(text,p))=>{dirty=true;STATE.with(|s|{let mut s=s.borrow_mut();let s=s.as_mut().unwrap();s.phase=text;s.progress=p;});}
               Ok(Message::Choose)=>{dirty=true;STATE.with(|s|s.borrow_mut().as_mut().unwrap().choosing=true);}
               Err(mpsc::TryRecvError::Empty)=>break,
            }
         }
         if quit { break; }
         let (choosing, can_stay, can_update)=STATE.with(|s|{
            let mut s=s.borrow_mut();let s=s.as_mut().unwrap();s.tick=(s.tick+8)%624;
            (s.choosing,s.versions.as_ref().is_some_and(|v|v.can_stay),s.versions.as_ref().is_some_and(|v|v.can_update))
         });
         if last_choosing!=choosing {
            dirty=true;
            for b in buttons { ShowWindow(b,if choosing {SW_SHOW} else {SW_HIDE}); }
            if choosing {
               EnableWindow(buttons[1],can_stay as i32);
               EnableWindow(buttons[2],can_update as i32);
               SetWindowTextW(buttons[2],wide(if can_stay {"Update"} else {"Install"}).as_ptr());
               SetFocus(if can_stay {buttons[1]} else if can_update {buttons[2]} else {buttons[0]});
            }
            last_choosing=choosing;
         }
         while PeekMessageW(&mut msg,null_mut(),0,0,PM_REMOVE)!=0 {
            if msg.message==WM_QUIT {quit=true;break;}
            if IsDialogMessageW(hwnd,&msg)==0 {TranslateMessage(&msg);DispatchMessageW(&msg);}
         }
         if quit {break;}
         if dirty || !choosing { InvalidateRect(hwnd,std::ptr::null(),0); }
         thread::sleep(Duration::from_millis(32));
      }
      DestroyWindow(hwnd);
      STATE.with(|s|*s.borrow_mut()=None);
   }
}
