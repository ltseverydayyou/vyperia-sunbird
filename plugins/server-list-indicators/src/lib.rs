use std::{cell::RefCell, collections::{BTreeMap, BTreeSet}};

use exports::sunbird::plugin::ui_handler::Event;
use sunbird::plugin::{
   discord_write::command,
   gateway::{Filter, Payload, Subscription, subscribe},
   host::{current_user, defer, running_on, sleep},
   json::Value,
   log::{
      Level,
      write,
   },
   types::{Place, Platform},
   ui::{
      Button,
      ButtonStyle,
      Component,
      Mounted,
      Node,
      mount,
   },
};
use sunbird_sdk::Slot;

#[derive(Clone, Copy, sunbird_sdk::Choice)]
enum Mode {
   #[choice(value = "friends", label = "Online friends")]
   Friends,
   #[choice(value = "servers", label = "Servers")]
   Servers,
   #[choice(value = "both", label = "Online friends and servers")]
   Both,
}

#[derive(sunbird_sdk::Settings)]
struct Options {
   #[setting(key = "mode", title = "Show in server list", default = Mode::Friends)]
   mode: Mode,
}

#[derive(Default)]
struct MobileState {
   hooks: Vec<Subscription>,
   account: Option<u64>,
   friends: BTreeSet<u64>,
   presence: BTreeMap<u64, bool>,
   seeded: bool,
   servers: Option<usize>,
}

thread_local! {
   static NODE: RefCell<Option<(Node, Mounted)>> = const { RefCell::new(None) };
   static MOBILE: RefCell<MobileState> = RefCell::default();
}

fn mobile() -> bool {
   matches!(running_on(), Platform::Android | Platform::Ios)
}

fn reset_account() -> bool {
   let account = current_user();
   MOBILE.with_borrow_mut(|state| {
      if state.account == account {
         return false;
      }
      state.account = account;
      state.friends.clear();
      state.presence.clear();
      state.seeded = false;
      state.servers = None;
      true
   })
}

fn paint_mobile() {
   let choice = Options::load().mode;
   let label = MOBILE.with_borrow(|state| {
      let mut lines = Vec::new();
      if matches!(choice, Mode::Friends | Mode::Both) {
         let online = state.presence.iter().filter(|(id, online)| **online && state.friends.contains(id)).count();
         let label = if state.seeded { format!("{online} online") } else { format!("{online}+ online") };
         lines.push(label);
      }
      if matches!(choice, Mode::Servers | Mode::Both) {
         lines.push(state.servers.map_or_else(|| "Servers…".to_owned(), |count| format!("{count} servers")));
      }
      lines.join("\n")
   });
   paint(label);
}

fn paint(label: String) {
   NODE.with_borrow(|node| {
      if let Some((node, _)) = node
         && let Err(err) = node.update(&button(label))
      {
         write(Level::Warn, &format!("server-list-indicators: {err}"));
      }
   });
}

async fn refresh_mobile() {
   reset_account();
   let Some(account) = current_user() else { return };
   let ids = command("list_friend_ids".to_owned(), "{}".to_owned()).await.ok()
      .and_then(|body| Value::parse(&body))
      .map(|result| result.items().iter().filter_map(Value::unsigned).collect::<BTreeSet<_>>());
   let servers = count("list_guilds", "{}").await;
   if current_user() != Some(account) {
      return;
   }
   MOBILE.with_borrow_mut(|state| {
      if state.account != Some(account) {
         return;
      }
      if let Some(ids) = ids {
         state.friends = ids;
         state.presence.retain(|id, _| state.friends.contains(id));
      }
      state.servers = servers;
   });
   paint_mobile();
}

fn seen_presence(state: &mut MobileState, presence: &Value) -> bool {
   let id = presence.get("user_id").and_then(|id| id.unsigned())
      .or_else(|| presence.get("user").and_then(|user| user.get("id")).and_then(|id| id.unsigned()));
   let Some(id) = id.filter(|id| state.friends.contains(id)) else { return false };
   let Some(status) = presence.get("status").and_then(|status| status.text()) else { return false };
   let online = matches!(status.as_str(), "online" | "idle" | "dnd");
   state.presence.insert(id, online) != Some(online)
}

fn button(label: String) -> Component {
   Component::Button(Button {
      label,
      icon: None,
      style: ButtonStyle::Secondary,
      active: false,
      disabled: false,
   })
}

async fn count(name: &str, args: &str) -> Option<usize> {
   let raw = command(name.to_owned(), args.to_owned())
      .await
      .inspect_err(|err| write(Level::Warn, &format!("server-list-indicators: {err}")))
      .ok()?;
   Some(Value::parse(&raw)?.items().len())
}

async fn refresh() {
   let (friends, servers) = match Options::load().mode {
      Mode::Friends => (true, false),
      Mode::Servers => (false, true),
      Mode::Both => (true, true),
   };
   let mut lines = Vec::new();
   if friends {
      let online = count("list_relationships", r#"{"filter":"online"}"#).await;
      lines.push(online.map_or_else(|| "? online".to_owned(), |n| format!("{n} online")));
   }
   if servers {
      lines.push(match count("list_guilds", "{}").await {
         Some(1) => "1 server".to_owned(),
         Some(n) => format!("{n} servers"),
         None => "? servers".to_owned(),
      });
   }
   paint(lines.join("\n"));
}

struct ServerListIndicators;

#[sunbird_sdk::plugin(
   grants: [discord_write, gateway],
   settings: Options,
   description: "Shows online friend and server counts under Home",
   version: "1.1.0",
   author: "hadros, port of Vencord's ServerListIndicators by Rini",
)]
impl Plugin for ServerListIndicators {
   async fn init() -> Result<(), String> {
      let node = Node::create(0, &button("Counts".to_owned()))?;
      match mount(Slot::ServerList.name(), &node) {
         Ok(mounted) => {
            NODE.set(Some((node, mounted)));
            if mobile() {
               let filter = Filter { channel: None, guild: None, author: None };
               let hooks = [
                  "READY", "READY_SUPPLEMENTAL", "PRESENCE_UPDATE", "PRESENCES_REPLACE",
                  "GUILD_CREATE", "GUILD_DELETE", "RELATIONSHIP_ADD", "RELATIONSHIP_REMOVE",
               ].into_iter().filter_map(|event| subscribe(0, event, filter).ok()).collect();
               MOBILE.with_borrow_mut(|state| state.hooks = hooks);
            }
            defer(0, 0);
         },
         Err(err) => {
            write(
               Level::Info,
               &format!(
                  "server-list-indicators: no server list button: {}",
                  err.name()
               ),
            );
         },
      }
      Ok(())
   }

   async fn gateway_event(_tag: u32, payload: &Payload) {
      match payload.event().as_str() {
         "PRESENCE_UPDATE" => {
            if reset_account() {
               refresh_mobile().await;
            }
            let changed = MOBILE.with_borrow_mut(|state| seen_presence(state, &payload.json()));
            if changed { paint_mobile(); }
         },
         "READY_SUPPLEMENTAL" | "PRESENCES_REPLACE" => {
            refresh_mobile().await;
            let data = payload.json();
            let presences = data.get("merged_presences").and_then(|merged| merged.get("friends"));
            let entries = presences.as_ref().map_or_else(|| data.items(), Value::items);
            if presences.is_some() || !entries.is_empty() {
               MOBILE.with_borrow_mut(|state| {
                  state.presence.clear();
                  for entry in entries { seen_presence(state, &entry); }
                  state.seeded = payload.event() == "READY_SUPPLEMENTAL";
               });
               paint_mobile();
            }
         },
         _ => refresh_mobile().await,
      }
   }

   async fn deferred(_tag: u32, _id: u64) {
      if mobile() {
         refresh_mobile().await;
         return;
      }
      loop {
         refresh().await;
         sleep(30_000).await;
      }
   }

   async fn ui_event(_tag: u32, event: Event, _place: Place) {
      if matches!(event, Event::Press) {
         if mobile() { refresh_mobile().await; }
         else { refresh().await; }
      }
   }

   async fn setting_changed(_key: OptionsKey, _options: Options) {
      if mobile() { paint_mobile(); }
      else { refresh().await; }
   }
}
