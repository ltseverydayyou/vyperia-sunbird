use std::sync::{
   OnceLock,
   mpsc::{SyncSender, sync_channel},
};

use ::windows::{
   Data::Xml::Dom::XmlDocument,
   UI::Notifications::{NotificationSetting, ToastNotification, ToastNotificationManager},
   Win32::{
      System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize},
      UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
   },
   core::HSTRING,
};

const APP_ID: &str = "com.discord.libdiscord";
static QUEUE: OnceLock<SyncSender<(String, String)>> = OnceLock::new();

pub fn foreground() -> bool {
   let mut pid = 0;
   // SAFETY: the foreground HWND may disappear, in which case the query returns zero.
   unsafe {
      let hwnd = GetForegroundWindow();
      if !hwnd.is_invalid() {
         let _ = GetWindowThreadProcessId(hwnd, Some(&raw mut pid));
      }
   }
   pid == std::process::id()
}

fn escape(text: &str, limit: usize) -> String {
   let mut out = String::new();
   for c in text.chars().take(limit) {
      match c {
         '&' => out.push_str("&amp;"),
         '<' => out.push_str("&lt;"),
         '>' => out.push_str("&gt;"),
         '\u{9}' | '\u{a}' | '\u{d}' => out.push(c),
         c if c >= ' ' && c != '\u{fffe}' && c != '\u{ffff}' => out.push(c),
         _ => {},
      }
   }
   out
}

fn deliver(title: &str, body: &str) -> ::windows::core::Result<()> {
   let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(APP_ID))?;
   if notifier.Setting()? != NotificationSetting::Enabled {
      return Ok(());
   }
   let xml = XmlDocument::new()?;
   let title = escape(title, 200);
   let body = escape(body, 500);
   xml.LoadXml(&HSTRING::from(format!(
      "<toast><visual><binding template=\"ToastGeneric\"><text>{title}</text><text>{body}</text></binding></visual></toast>"
   )))?;
   let toast = ToastNotification::CreateToastNotification(&xml)?;
   notifier.Show(&toast)
}

pub fn show(title: &str, body: &str) -> bool {
   let sender = QUEUE.get_or_init(|| {
      let (sender, receiver) = sync_channel::<(String, String)>(32);
      std::thread::spawn(move || {
         // SAFETY: this dedicated thread owns its WinRT apartment.
         if let Err(err) = unsafe { RoInitialize(RO_INIT_MULTITHREADED) } {
            log::warn!("desktop notifications: WinRT unavailable: {err}");
            return;
         }
         while let Ok((title, body)) = receiver.recv() {
            if let Err(err) = deliver(&title, &body) {
               log::warn!("desktop notification delivery failed: {err}");
            }
         }
         // SAFETY: balances the successful initialization above.
         unsafe { RoUninitialize() };
      });
      sender
   });
   sender.try_send((title.to_owned(), body.to_owned())).is_ok()
}

#[cfg(test)]
mod tests {
   use super::escape;

   #[test]
   fn notification_text_is_not_xml() {
      assert_eq!(escape("<a>&\u{0}\n", 100), "&lt;a&gt;&amp;\n");
      assert_eq!(escape("abcdef", 3), "abc");
   }
}
