use std::{ffi::CStr, ptr, sync::atomic::{AtomicI32, Ordering}};
use jni_sys::{JNIEnv, jclass, jobject, jvalue};
use crate::jvm::{self, Class, STRING, class, jni, method, signature, static_method};

const CONTEXT: Class = class!(android::content::Context);
const OBJECT: Class = class!(java::lang::Object);
const SEQUENCE: Class = class!(java::lang::CharSequence);
const MANAGER: Class = class!(android::app::NotificationManager);
const CHANNEL: Class = class!(android::app::NotificationChannel);
const BUILDER: Class = class!(android::app::Notification.Builder);
const NOTIFICATION: Class = class!(android::app::Notification);
const ACTIVITY_MANAGER: Class = class!(android::app::ActivityManager);
const PROCESS: Class = class!(android::app::ActivityManager.RunningAppProcessInfo);
const PACKAGE_MANAGER: Class = class!(android::content::pm::PackageManager);
const INTENT: Class = class!(android::content::Intent);
const PENDING: Class = class!(android::app::PendingIntent);
const ICONS: Class = class!(android::R.drawable);
const TAG: &str = "vyperia-sunbird";
const CHANNEL_ID: &str = "vyperia_plugin_alerts";
static NEXT: AtomicI32 = AtomicI32::new(0x5100_0000);

unsafe fn checked(env: *mut JNIEnv, obj: jobject, what: &str) -> Result<jobject, String> {
   unsafe {
      if jvm::clear_exception(env) || obj.is_null() { return Err(what.to_owned()); }
   }
   Ok(obj)
}

unsafe fn string(env: *mut JNIEnv, value: &str, max: usize) -> Result<jobject, String> {
   let data: Vec<u16> = value.chars().take(max).collect::<String>().encode_utf16().collect();
   unsafe { checked(env, jni!(env, NewString, data.as_ptr(), data.len() as i32), "notification text") }
}

unsafe fn object(env: *mut JNIEnv, class: jclass, obj: jobject, name: &CStr, sig: &CStr, args: &[jvalue]) -> Result<jobject, String> {
   unsafe {
      let m = method(env, class, name, sig)?;
      checked(env, jni!(env, CallObjectMethodA, obj, m, args.as_ptr()), "notification object call")
   }
}

unsafe fn manager(env: *mut JNIEnv, app: jobject) -> Result<jobject, String> {
   unsafe {
      let context = CONTEXT.find(env)?;
      let service = string(env, "notification", 32)?;
      object(env, context, app, c"getSystemService", signature!((STRING) -> OBJECT), &[jvalue{l:service}])
   }
}

unsafe fn foreground(env: *mut JNIEnv) -> Result<bool, String> {
   unsafe {
      let process = PROCESS.find(env)?;
      let init = method(env, process, c"<init>", signature!(() -> void))?;
      let info = checked(env, jni!(env, NewObjectA, process, init, ptr::null()), "process state")?;
      let activity = ACTIVITY_MANAGER.find(env)?;
      let state = static_method(env, activity, c"getMyMemoryState", signature!((PROCESS) -> void))?;
      jni!(env, CallStaticVoidMethodA, activity, state, [jvalue{l:info}].as_ptr());
      if jvm::clear_exception(env) { return Err("cannot read process state".into()); }
      let field = jni!(env, GetFieldID, process, c"importance".as_ptr(), c"I".as_ptr());
      if jvm::clear_exception(env) || field.is_null() { return Err("process importance unavailable".into()); }
      let importance = jni!(env, GetIntField, info, field);
      if jvm::clear_exception(env) { return Err("process importance read failed".into()); }
      Ok(matches!(importance, 100 | 200))
   }
}

unsafe fn open_intent(env: *mut JNIEnv, app: jobject) -> Result<jobject, String> {
   unsafe {
      let context = CONTEXT.find(env)?;
      let package = object(env, context, app, c"getPackageName", signature!(() -> STRING), &[])?;
      let pm = object(env, context, app, c"getPackageManager", signature!(() -> PACKAGE_MANAGER), &[])?;
      let pm_class = PACKAGE_MANAGER.find(env)?;
      let intent = object(env, pm_class, pm, c"getLaunchIntentForPackage", signature!((STRING) -> INTENT), &[jvalue{l:package}])?;
      let pending = PENDING.find(env)?;
      let activity = static_method(env, pending, c"getActivity", signature!((CONTEXT, int, INTENT, int) -> PENDING))?;
      checked(env, jni!(env, CallStaticObjectMethodA, pending, activity,
         [jvalue{l:app},jvalue{i:0},jvalue{l:intent},jvalue{i:0x0C00_0000}].as_ptr()), "notification launch intent")
   }
}

unsafe fn post(env: *mut JNIEnv, title: &str, body: Option<&str>) -> Result<Option<i32>, String> {
   unsafe {
      if foreground(env)? { return Ok(None); }
      let app = crate::install::application(env)?;
      let mgr = manager(env, app)?;
      let mgr_class = MANAGER.find(env)?;
      let enabled = method(env, mgr_class, c"areNotificationsEnabled", signature!(() -> boolean))?;
      let allowed = jni!(env, CallBooleanMethodA, mgr, enabled, ptr::null());
      if jvm::clear_exception(env) { return Err("notification permission unavailable".into()); }
      if !allowed { return Ok(None); }

      let channel_class = CHANNEL.find(env)?;
      let cid = string(env, CHANNEL_ID, 64)?;
      let name = string(env, "Vyperia plugin alerts", 64)?;
      let init = method(env, channel_class, c"<init>", signature!((STRING, SEQUENCE, int) -> void))?;
      let channel = checked(env, jni!(env, NewObjectA, channel_class, init,
         [jvalue{l:cid},jvalue{l:name},jvalue{i:3}].as_ptr()), "notification channel")?;
      let create = method(env, mgr_class, c"createNotificationChannel", signature!((CHANNEL) -> void))?;
      jni!(env, CallVoidMethodA, mgr, create, [jvalue{l:channel}].as_ptr());
      if jvm::clear_exception(env) { return Err("create notification channel failed".into()); }

      let builder_class = BUILDER.find(env)?;
      let init = method(env, builder_class, c"<init>", signature!((CONTEXT, STRING) -> void))?;
      let builder = checked(env, jni!(env, NewObjectA, builder_class, init,
         [jvalue{l:app},jvalue{l:cid}].as_ptr()), "notification builder")?;
      let icons = ICONS.find(env)?;
      let field = jni!(env, GetStaticFieldID, icons, c"ic_dialog_info".as_ptr(), c"I".as_ptr());
      if jvm::clear_exception(env) || field.is_null() { return Err("notification icon unavailable".into()); }
      let icon = jni!(env, GetStaticIntField, icons, field);
      if jvm::clear_exception(env) || icon == 0 { return Err("invalid notification icon".into()); }

      let title = string(env, title, 200)?;
      let body = string(env, body.unwrap_or_default(), 1000)?;
      object(env, builder_class, builder, c"setSmallIcon", signature!((int) -> BUILDER), &[jvalue{i:icon}])?;
      object(env, builder_class, builder, c"setContentTitle", signature!((SEQUENCE) -> BUILDER), &[jvalue{l:title}])?;
      object(env, builder_class, builder, c"setContentText", signature!((SEQUENCE) -> BUILDER), &[jvalue{l:body}])?;
      object(env, builder_class, builder, c"setAutoCancel", signature!((boolean) -> BUILDER), &[jvalue{z:true}])?;
      object(env, builder_class, builder, c"setVisibility", signature!((int) -> BUILDER), &[jvalue{i:0}])?;
      if let Ok(intent) = open_intent(env, app) {
         object(env, builder_class, builder, c"setContentIntent", signature!((PENDING) -> BUILDER), &[jvalue{l:intent}])?;
      }
      let notice = object(env, builder_class, builder, c"build", signature!(() -> NOTIFICATION), &[])?;
      let tag = string(env, TAG, 64)?;
      let id = NEXT.fetch_add(1, Ordering::Relaxed);
      let notify = method(env, mgr_class, c"notify", signature!((STRING, int, NOTIFICATION) -> void))?;
      jni!(env, CallVoidMethodA, mgr, notify, [jvalue{l:tag},jvalue{i:id},jvalue{l:notice}].as_ptr());
      if jvm::clear_exception(env) { return Err("notification delivery failed".into()); }
      Ok(Some(id))
   }
}

pub fn background(title: &str, body: Option<&str>) -> Option<i32> {
   let env = jvm::env()?;
   let result = unsafe {
      if jni!(env, PushLocalFrame, 64) != 0 { jvm::clear_exception(env); return None; }
      let result = post(env, title, body);
      jvm::clear_exception(env);
      jni!(env, PopLocalFrame, ptr::null_mut());
      result
   };
   match result {
      Ok(id) => id,
      Err(err) => { log::warn!("plugin notification: {err}"); None }
   }
}

pub fn cancel(id: i32) {
   let Some(env) = jvm::env() else { return };
   unsafe {
      if jni!(env, PushLocalFrame, 16) != 0 { jvm::clear_exception(env); return; }
      let result = (|| -> Result<(), String> {
         let app = crate::install::application(env)?;
         let mgr = manager(env, app)?;
         let class = MANAGER.find(env)?;
         let tag = string(env, TAG, 64)?;
         let method = method(env, class, c"cancel", signature!((STRING, int) -> void))?;
         jni!(env, CallVoidMethodA, mgr, method, [jvalue{l:tag},jvalue{i:id}].as_ptr());
         if jvm::clear_exception(env) { return Err("notification cancellation failed".into()); }
         Ok(())
      })();
      jvm::clear_exception(env);
      jni!(env, PopLocalFrame, ptr::null_mut());
      if let Err(err) = result { log::warn!("plugin notification: {err}"); }
   }
}
