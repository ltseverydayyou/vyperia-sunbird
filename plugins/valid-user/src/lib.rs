use std::{
   cell::RefCell,
   collections::{
      HashMap,
      VecDeque,
   },
};

use exports::sunbird::plugin::rewrite_handler;
use sunbird::plugin::{
   discord::{
      Interceptor,
      Method,
      Request,
      Response,
      Route,
      get,
   },
   discord_write::intercept_responses,
   entities::Body,
   gateway::{
      Filter,
      Payload,
      Subscription,
      subscribe,
   },
   host::{
      current_user,
      defer,
      now,
   },
   json::Value,
   log::{
      Level,
      write,
   },
   rewrite::{
      enqueue,
      intercept,
   },
   stores::{
      Cell,
      cached_message,
      sql,
   },
};
use sunbird_sdk::{
   Api,
   Event,
};

const USERS_MAX: usize = 20_000;
const MISSES_MAX: usize = 5_000;
const WAITING_MAX: usize = 2_000;
/// Also the most ids one users query binds.
const PENDING_MAX: usize = 500;
// A message with more unknown users than this, like a bot's leaderboard, gets
// what the cache has and never a request of the plugin's own.
const ASK_MAX: usize = 3;

#[derive(Clone, Copy, PartialEq, Eq, sunbird_sdk::Tag)]
enum Hook {
   MessageCreate,
   MessageUpdate,
   MessageDelete,
   MessageDeleteBulk,
   Messages,
   Lookup,
}

#[derive(Clone, sunbird_sdk::FromJson, sunbird_sdk::ToJson)]
struct User {
   id:            String,
   username:      String,
   global_name:   Option<String>,
   discriminator: Option<String>,
   avatar:        Option<String>,
   #[json(skip_if_none)]
   bot:           Option<bool>,
}

struct Waiting {
   guild: Option<u64>,
   unknown: Vec<u64>,
   added: bool,
}

#[derive(Default)]
struct State {
   account:  Option<u64>,
   users:    HashMap<u64, User>,
   misses:   HashMap<u64, u64>,
   retry_at: u64,
   waiting:  HashMap<(u64, u64), Waiting>,
   /// Ids being looked up, and whether the API may be asked for each.
   pending:  HashMap<u64, (bool, Option<u64>)>,
   batch:    Vec<u64>,
   fetch:    VecDeque<(u64, Option<u64>)>,
   fetching: bool,
}

thread_local! {
   static STATE: RefCell<State> = RefCell::new(State::default());
   static HOOKS: RefCell<Vec<Subscription>> = const { RefCell::new(Vec::new()) };
   static INTERCEPTORS: RefCell<Vec<Interceptor>> = const { RefCell::new(Vec::new()) };
}

fn items(value: Option<Value>) -> Vec<Value> {
   value.map(|value| value.items()).unwrap_or_default()
}

fn label(name: &str) -> String {
   let mut escaped = String::new();
   for c in name.chars().take(80) {
      if c.is_control() { continue; }
      if "\\[]*_~`|<>".contains(c) { escaped.push('\\'); }
      escaped.push(c);
   }
   escaped
}

fn replace_mentions(text: &str, users: &HashMap<u64, User>, links: bool, unknown: &mut Vec<u64>) -> String {
   let mut out = String::with_capacity(text.len());
   let mut rest = text;
   let mut code = 0;
   while !rest.is_empty() {
      if rest.starts_with('\\') {
         let mut chars = rest.char_indices();
         chars.next();
         if let Some((at, c)) = chars.next() {
            let end = at + c.len_utf8();
            out.push_str(&rest[..end]);
            rest = &rest[end..];
            continue;
         }
      }
      if rest.starts_with('`') {
         let n = rest.bytes().take_while(|b| *b == b'`').count();
         if code == 0 { code = n; } else if code == n { code = 0; }
         out.push_str(&rest[..n]);
         rest = &rest[n..];
         continue;
      }
      if code == 0 && let Some(part) = rest.strip_prefix("<@") {
         let digits = part.strip_prefix('!').unwrap_or(part);
         let n = digits.bytes().take_while(u8::is_ascii_digit).count();
         if (17..=20).contains(&n) && digits[n..].starts_with('>')
            && let Ok(id) = digits[..n].parse::<u64>()
         {
            let end = rest.len()-digits.len()+n+1;
            if let Some(user) = users.get(&id) {
               let name = user.global_name.as_deref().filter(|v| !v.is_empty()).unwrap_or(&user.username);
               if links {
                  out.push_str(&format!("[@{}](https://discord.com/users/{id})", label(name)));
               } else {
                  out.push('@');
                  out.extend(name.chars().filter(|c| !c.is_control()).take(80));
               }
            } else {
               if !unknown.contains(&id) { unknown.push(id); }
               out.push_str(&rest[..end]);
            }
            rest = &rest[end..];
            continue;
         }
      }
      let c = rest.chars().next().unwrap();
      out.push(c);
      rest = &rest[c.len_utf8()..];
   }
   out
}

fn field(parent: &Value, key: &str, users: &HashMap<u64, User>, links: bool, unknown: &mut Vec<u64>) {
   if let Some(text) = parent.get(key).and_then(|v| v.text()) {
      let updated = replace_mentions(&text, users, links, unknown);
      if updated != text { parent.set(key, &updated.to_json()); }
   }
}

fn display(message: &Value, users: &HashMap<u64, User>, unknown: &mut Vec<u64>) {
   // Never manufacture mention metadata: it is used for notification decisions.
   // Preserve the message body, including real pings, verbatim.
   for embed in items(message.get("embeds")) {
      field(&embed, "title", users, false, unknown);
      field(&embed, "description", users, true, unknown);
      if let Some(footer) = embed.get("footer") {
         field(&footer, "text", users, false, unknown);
      }
      if let Some(author) = embed.get("author") {
         field(&author, "name", users, false, unknown);
      }
      for item in items(embed.get("fields")) {
         field(&item, "name", users, false, unknown);
         field(&item, "value", users, true, unknown);
      }
   }
}

fn id_of(value: &Value, key: &str) -> Option<u64> {
   value.get(key)?.unsigned()
}

impl State {
   fn learn(&mut self, value: Option<Value>) -> Option<User> {
      let user = User::from_json(value?)?;
      let id = user.id.parse().ok()?;
      if self.users.len() >= USERS_MAX {
         self.users.clear();
      }
      self.users.insert(id, user.clone());
      self.misses.remove(&id);
      self.settle(id, Some(&user));
      Some(user)
   }

   fn settle(&mut self, id: u64, user: Option<&User>) {
      self.pending.remove(&id);
      let users = &self.users;
      self.waiting.retain(|&(channel, message), entry| {
         let Some(at) = entry.unknown.iter().position(|unknown| *unknown == id) else {
            return true;
         };
         entry.unknown.swap_remove(at);
         entry.added |= user.is_some();
         if !entry.unknown.is_empty() { return true; }
         if entry.added
            && let Some(cached) = cached_message(Some(channel), message)
            && let Some(current) = Value::parse(&cached.json().to_text())
            && let Some(before) = current.get("embeds").map(|v| v.to_text())
         {
            display(&current, users, &mut Vec::new());
            if let Some(after) = current.get("embeds").map(|v| v.to_text())
               && after != before
               && let Some(update) = Value::parse("{}")
            {
               update.set("id", &message.to_string().to_json());
               update.set("channel_id", &channel.to_string().to_json());
               if let Some(guild) = entry.guild { update.set("guild_id", &guild.to_string().to_json()); }
               update.set("embeds", &after);
               if let Err(err) = enqueue(Event::MessageUpdate.name(), &update.to_text()) {
                  write(Level::Warn, &format!("updating embed labels: {err:?}"));
               }
            }
         }
         false
      });
   }

   fn miss(&mut self, id: u64) {
      if self.misses.len() >= MISSES_MAX {
         self.misses.clear();
      }
      self.misses.insert(id, now().saturating_add(120_000));
      self.settle(id, None);
   }

   /// Queues `id` for a lookup, false once too many are queued.
   fn queue(&mut self, id: u64, ask: bool, guild: Option<u64>) -> bool {
      if let Some((may, server)) = self.pending.get_mut(&id) {
         *may |= ask;
         if server.is_none() { *server = guild; }
         return true;
      }
      if self.pending.len() >= PENDING_MAX {
         return false;
      }
      if self.batch.is_empty() {
         defer(Hook::Lookup.into(), 0);
      }
      self.batch.push(id);
      self.pending.insert(id, (ask, guild));
      true
   }

   fn watch(&mut self, message: &Value, fallback_guild: Option<u64>) {
      let (Some(id), Some(channel)) = (id_of(message, "id"), id_of(message, "channel_id")) else { return; };
      self.learn(message.get("author"));
      for user in items(message.get("mentions")) { self.learn(Some(user)); }
      if message.get("embeds").is_none() { return; }
      let guild = id_of(message, "guild_id").or(fallback_guild);
      let mut unknown = Vec::new();
      display(message, &self.users, &mut unknown);
      self.waiting.remove(&(channel, id));
      let at = now();
      self.misses.retain(|_, expiry| *expiry > at);
      unknown.retain(|id| !self.misses.contains_key(id));
      let ask = at >= self.retry_at && unknown.len() <= ASK_MAX;
      let unknown = unknown.into_iter().filter(|id| self.queue(*id, ask, guild)).collect::<Vec<_>>();
      if unknown.is_empty() { return; }
      if self.waiting.len() >= WAITING_MAX { self.waiting.clear(); }
      self.waiting.insert((channel, id), Waiting { guild, unknown, added: false });
   }

}

/// Phoenix often has the user stored from elsewhere, and one query beats any
/// request.
async fn cached(ids: &[u64]) -> Vec<String> {
   let marks = vec!["?"; ids.len()].join(",");
   let query = format!("SELECT CAST(v AS TEXT) FROM users WHERE k IN ({marks})");
   let keys = ids.iter().map(|id| format!("{id:020}")).collect();
   match sql(query, keys).await {
      Ok(rows) => {
         rows
            .rows
            .into_iter()
            .filter_map(|row| {
               match row.into_iter().next()? {
                  Cell::Text(text) => Some(text),
                  Cell::Blob(bytes) => String::from_utf8(bytes).ok(),
                  _ => None,
               }
            })
            .collect()
      },
      Err(err) => {
         write(Level::Warn, &format!("reading Phoenix's users: {err}"));
         Vec::new()
      },
   }
}

fn sync_account() -> bool {
   let account = current_user();
   STATE.with_borrow_mut(|state| {
      if state.account != account { *state = State { account, ..State::default() }; }
   });
   account.is_some()
}

async fn guild_for(channel: u64) -> Option<u64> {
   let rows = sql("SELECT substr(k,1,20) FROM channels WHERE substr(k,22)=? LIMIT 2".into(),
      vec![format!("{channel:020}")]).await.ok()?.rows;
   if rows.len() != 1 { return None; }
   match rows.first()?.first()? {
      Cell::Text(text) => text.parse::<u64>().ok().filter(|id| *id != 0),
      _ => None,
   }
}

enum Lookup {
   User(Value),
   Missing,
   RateLimited(u64),
}

async fn lookup(path: String) -> Lookup {
   let Ok(response) = get(path).await else { return Lookup::Missing; };
   let body = Value::parse(&response.body);
   if response.status == 200 {
      return body.and_then(|v| v.get("user")).map_or(Lookup::Missing, Lookup::User);
   }
   if response.status == 429 {
      let retry = body.and_then(|v| v.get("retry_after")).and_then(|v| v.number()).unwrap_or(1.0);
      let ms = if retry.is_finite() { (retry.max(1.0) * 1000.0).ceil() as u64 } else { 60_000 };
      return Lookup::RateLimited(ms);
   }
   Lookup::Missing
}

async fn fetch() {
   let account = current_user();
   loop {
      if current_user() != account { sync_account(); return; }
      let Some((id, guild)) = STATE.with_borrow_mut(|state| {
         let item = state.fetch.pop_front();
         state.fetching = item.is_some();
         item
      }) else { return; };
      if STATE.with_borrow(|state| now() < state.retry_at) {
         STATE.with_borrow_mut(|state| state.settle(id, None));
         continue;
      }
      let mut result = Lookup::Missing;
      if let Some(guild) = guild {
         result = lookup(format!("/guilds/{guild}/members/{id}")).await;
      }
      if current_user() != account { sync_account(); return; }
      if matches!(result, Lookup::Missing) {
         let guild = guild.map(|g| format!("&guild_id={g}")).unwrap_or_default();
         result = lookup(format!("/users/{id}/profile?with_mutual_guilds=false&with_mutual_friends=false{guild}")).await;
      }
      if current_user() != account { sync_account(); return; }
      STATE.with_borrow_mut(|state| {
         match result {
            Lookup::User(user) if id_of(&user, "id") == Some(id) => {
               if state.learn(Some(user)).is_none() { state.miss(id); }
            },
            Lookup::RateLimited(ms) => {
               state.retry_at = now().saturating_add(ms);
               state.settle(id, None);
            },
            _ => state.miss(id),
         }
      });
   }
}

struct ValidUser;

#[sunbird_sdk::plugin(
   grants: [rewrite, discord_write],
   description: "Fixes mentions of people Phoenix hasn't loaded showing up as @unknown-user",
   version: "1.1.0",
   author: "yuax",
   tags: Hook,
)]
impl Plugin for ValidUser {
   async fn init() -> Result<(), String> {
      let all = Filter {
         channel: None,
         guild:   None,
         author:  None,
      };
      HOOKS.set(vec![
         intercept(Hook::MessageCreate.into(), Event::MessageCreate.name(), all)?,
         intercept(Hook::MessageUpdate.into(), Event::MessageUpdate.name(), all)?,
         subscribe(Hook::MessageDelete.into(), Event::MessageDelete.name(), all)?,
         subscribe(
            Hook::MessageDeleteBulk.into(),
            Event::MessageDeleteBulk.name(),
            all,
         )?,
      ]);
      INTERCEPTORS.set(vec![intercept_responses(Hook::Messages.into(), &Route {
         method:   Some(Method::Get),
         endpoint: Api::Messages.into(),
      })]);
      Ok(())
   }

   fn rewrite(_tag: Hook, payload: &Payload) -> rewrite_handler::Verdict {
      if sync_account() { STATE.with_borrow_mut(|state| state.watch(&payload.json(), payload.guild())); }
      rewrite_handler::Verdict::Keep
   }

   async fn gateway_event(tag: Hook, payload: &Payload) {
      if !sync_account() { return; }
      let json = payload.json();
      let Some(channel) = id_of(&json, "channel_id") else {
         return;
      };
      let ids = match tag {
         Hook::MessageDelete => id_of(&json, "id").into_iter().collect(),
         Hook::MessageDeleteBulk => {
            items(json.get("ids"))
               .into_iter()
               .filter_map(|id| id.unsigned())
               .collect()
         },
         _ => Vec::new(),
      };
      STATE.with_borrow_mut(|state| {
         for id in ids {
            state.waiting.remove(&(channel, id));
         }
      });
   }

   async fn discord_rewrite_response(
      _tag: Hook,
      _request: Request,
      status: u16,
      body: &Body,
   ) -> Option<Response> {
      if status != 200 || !sync_account() {
         return None;
      }
      let list = body.json()?.items();
      let account = current_user();
      let mut guild = _request.guild.or_else(|| list.iter().find_map(|m| id_of(m, "guild_id")));
      if guild.is_none() && list.iter().any(|m| !items(m.get("embeds")).is_empty())
         && let Some(channel) = _request.channel.or_else(|| list.first().and_then(|m| id_of(m, "channel_id")))
      {
         guild = guild_for(channel).await;
      }
      if current_user() != account { sync_account(); return None; }
      STATE.with_borrow_mut(|state| {
         // Authors go first, since a message often mentions someone who wrote
         // further up the same page.
         for message in &list {
            state.learn(message.get("author"));
         }
         for message in &list {
            state.watch(message, guild);
         }
      });
      None
   }

   async fn deferred(tag: Hook, _id: u64) {
      if tag != Hook::Lookup {
         return;
      }
      if !sync_account() { return; }
      let account = current_user();
      let ids = STATE.with_borrow_mut(|state| std::mem::take(&mut state.batch));
      if ids.is_empty() { return; }
      let rows = cached(&ids).await;
      if current_user() != account { sync_account(); return; }
      let start = STATE.with_borrow_mut(|state| {
         for text in rows {
            state.learn(Value::parse(&text));
         }
         for id in ids {
            match state.pending.get(&id).copied() {
               Some((true, guild)) => state.fetch.push_back((id, guild)),
               // Unasked ids give up without a miss, so a message that may ask
               // still can.
               Some((false, _)) => state.settle(id, None),
               None => {},
            }
         }
         let start = !state.fetching && !state.fetch.is_empty();
         state.fetching |= start;
         start
      });
      if start {
         fetch().await;
      }
   }
}
