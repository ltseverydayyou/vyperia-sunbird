use std::{collections::{BTreeMap, BTreeSet}, path::Path, thread, time::{Duration, Instant}};

use phoenix_runtime::{discord::DiscordError, store};
use serde::Deserialize;
use serde_json::{Value, json};

const READ_STATES: &str = "
   SELECT substr(c.k, 22) AS channel, substr(c.k, 1, 20) AS guild,
          CAST(r.v AS TEXT) AS state, CAST(c.v AS TEXT) AS data
   FROM channels c LEFT JOIN read_states r ON r.k = substr(c.k, 22)
   WHERE length(c.k) = 41 AND substr(c.k, 21, 1) = ':'";

#[derive(Deserialize)]
struct ReadState {
   #[serde(default)]
   last_message_id: Value,
   #[serde(default)]
   ack_message_id: Value,
   #[serde(default)]
   mention_count: u32,
}

#[derive(Deserialize)]
struct ChannelState {
   #[serde(rename = "type")]
   kind: u8,
   #[serde(default)]
   last_message_id: Value,
}

struct Unread {
   guild: u64,
   channel: u64,
   latest: u64,
   seen: u64,
}

fn snowflake(value: &Value) -> Option<u64> {
   value.as_u64().or_else(|| value.as_str()?.parse().ok())
}

fn unread(db: &Path) -> Result<Vec<Unread>, store::StoreError> {
   Ok(store::query(db, READ_STATES, &[])?.rows.iter().filter_map(|row| {
      let [channel, guild, state, data] = row.as_slice() else { return None };
      let data: ChannelState = serde_json::from_str(data.text()?).ok()?;
      if !matches!(data.kind, 0 | 1 | 2 | 3 | 5 | 10 | 11 | 12 | 13 | 15 | 16) { return None; }
      let state: ReadState = serde_json::from_str(state.text()?).ok()?;
      let latest = snowflake(&state.last_message_id).unwrap_or_default().max(snowflake(&data.last_message_id).unwrap_or_default());
      let seen = snowflake(&state.ack_message_id).unwrap_or_default();
      let latest = latest.max(if state.mention_count > 0 { seen } else { 0 });
      (latest > 0 && (latest > seen || state.mention_count > 0)).then_some(Unread {
         channel: channel.text()?.parse().ok()?,
         guild: guild.text()?.parse().ok()?,
         latest,
         seen,
      })
   }).collect())
}

const ACK_WAIT_BUDGET: Duration = Duration::from_secs(120);
const MAX_ACK_RETRIES: usize = 6;

fn retry_delay(response: &phoenix_runtime::fetch::Response) -> Duration {
   let seconds = serde_json::from_slice::<Value>(&response.body).ok()
      .and_then(|value| value.get("retry_after").and_then(|value|
         value.as_f64().or_else(|| value.as_str()?.parse().ok())))
      .or_else(|| response.headers.iter().find(|(key, _)| key.eq_ignore_ascii_case("retry-after"))
         .and_then(|(_, value)| value.parse().ok()))
      .filter(|seconds: &f64| seconds.is_finite() && *seconds >= 0.0)
      .unwrap_or(10.0);
   if seconds > ACK_WAIT_BUDGET.as_secs_f64() {
      return ACK_WAIT_BUDGET + Duration::from_secs(1);
   }
   Duration::from_secs_f64(seconds.max(1.0) + 0.25)
}

pub fn run(name: &str, input: &str) -> Result<String, DiscordError> {
   let state = phoenix_runtime::state().ok_or(DiscordError::NotStarted)?;
   let files = state.files_dir();
   let account = store::current_user(&files).ok_or(DiscordError::NoSession)?;
   let db = files.join("store").join(account.to_string()).join("cache.sqlite");
   let failed = |message: String| DiscordError::Command { name: name.to_owned(), message };
   let db_error = |error: store::StoreError| failed(error.to_string());
   let result = match name {
      "list_guilds" => {
         let rows = store::query(&db, "SELECT k AS id FROM guilds", &[]).map_err(db_error)?;
         let ids = rows.rows.iter().filter_map(|row| {
            let id: u64 = row.first()?.text()?.parse().ok()?;
            Some(json!({ "id": id.to_string() }))
         }).collect::<Vec<_>>();
         json!(ids)
      },
      "list_friend_ids" => {
         let rows = store::query(
            &db, "SELECT k AS id FROM relationships WHERE json_extract(CAST(v AS TEXT), '$.type') = 1",
            &[],
         ).map_err(db_error)?;
         let ids = rows.rows.iter().filter_map(|row| row.first()?.text()?.parse::<u64>().ok())
            .map(|id| id.to_string()).collect::<Vec<_>>();
         json!(ids)
      },
      "list_unread_channels" => {
         let rows = unread(&db).map_err(db_error)?.into_iter().map(|row| json!({
            "guild_id": (row.guild != 0).then(|| row.guild.to_string()),
            "channel_id": row.channel.to_string(),
         })).collect::<Vec<_>>();
         json!(rows)
      },
      "guild_mute_settings" => {
         let args: Value = serde_json::from_str(input).map_err(|error| failed(error.to_string()))?;
         let id = args.get("guild_id").and_then(snowflake).ok_or_else(|| failed("missing guild ID".to_owned()))?;
         let rows = store::query(&db, "SELECT CAST(v AS TEXT) AS v FROM user_guild_settings WHERE k = ?",
            &[format!("{id:020}")]).map_err(db_error)?;
         let settings = rows.first("v").and_then(store::Cell::text)
            .map(serde_json::from_str::<Value>).transpose().map_err(|err| failed(err.to_string()))?;
         json!({ "state": settings.unwrap_or_else(|| json!({"muted": false})) })
      },
      "ack_guilds" => {
         #[derive(Deserialize)]
         struct Args { guild_ids: BTreeSet<String> }
         let args: Args = serde_json::from_str(input).map_err(|err| failed(err.to_string()))?;
         let ids = args.guild_ids.iter().filter_map(|id| id.parse::<u64>().ok())
            .filter(|&id| id != 0).collect::<BTreeSet<_>>();
         if ids.len() != args.guild_ids.len() || ids.is_empty() {
            return Err(failed("invalid guild list".to_owned()));
         }
         let updates = unread(&db).map_err(db_error)?.into_iter()
            .filter(|row| ids.contains(&row.guild))
            .collect::<Vec<_>>();
         let mut acknowledged = 0;
         let mut skipped = 0;
         let mut waited = Duration::ZERO;
         let mut retries = 0;
         for chunk in updates.chunks(100) {
            loop {
               if store::current_user(&files) != Some(account) {
                  return Err(failed(format!("Account changed after acknowledging {acknowledged} channels")));
               }
               let current = unread(&db).map_err(db_error)?.into_iter()
                  .map(|row| (row.channel, row)).collect::<BTreeMap<_, _>>();
               let pending = chunk.iter().filter(|row| {
                  current.get(&row.channel).is_some_and(|now| now.guild == row.guild
                     && (now.seen < row.latest || (now.seen == row.latest && now.latest == row.latest)))
               }).map(|row| json!({
                  "channel_id": row.channel.to_string(),
                  "message_id": row.latest.to_string(),
                  "read_state_type": 0,
               })).collect::<Vec<_>>();
               if pending.is_empty() {
                  skipped += chunk.len();
                  break;
               }
               let response = crate::discord::ack_read_states(
                  account, json!({ "read_states": pending }).to_string().into_bytes(),
               )?;
               if (200..300).contains(&response.status) {
                  acknowledged += pending.len();
                  skipped += chunk.len() - pending.len();
                  retries = 0;
                  break;
               }
               if response.status != 429 {
                  return Err(failed(format!("Discord returned HTTP {} after acknowledging {acknowledged} channels", response.status)));
               }
               let delay = retry_delay(&response);
               if retries >= MAX_ACK_RETRIES || waited.saturating_add(delay) > ACK_WAIT_BUDGET {
                  return Err(failed(format!("Discord is still rate limiting after {acknowledged} channels. Try again after its cooldown.")));
               }
               retries += 1;
               log::info!("read-all: HTTP 429, waiting {:.2}s before retrying the pending batch", delay.as_secs_f64());
               let _ = crate::picker::toast(&format!("Read All: Discord rate limit, retrying in {}s", delay.as_secs_f64().ceil() as u64));
               let started = Instant::now();
               thread::sleep(delay);
               waited = waited.saturating_add(started.elapsed());
            }
         }
         json!({ "acknowledged": acknowledged, "already_read": skipped })
      },
      _ => return Err(DiscordError::NoCommands),
   };
   if store::current_user(&files) != Some(account) {
      return Err(failed("the active Discord account changed".to_owned()));
   }
   Ok(json!({ "ok": result }).to_string())
}

#[cfg(test)]
mod tests {
   use super::*;
   use phoenix_runtime::fetch::Response;

   fn response(body: &str, headers: Vec<(String, String)>) -> Response {
      Response { status: 429, headers, body: body.as_bytes().to_vec() }
   }

   #[test]
   fn obeys_discord_retry_after() {
      assert_eq!(retry_delay(&response(r#"{"retry_after":2.5}"#, vec![])), Duration::from_millis(2750));
      assert_eq!(retry_delay(&response(r#"{"retry_after":"4"}"#, vec![])), Duration::from_millis(4250));
      assert_eq!(retry_delay(&response("{}", vec![("Retry-After".into(), "7".into())])), Duration::from_millis(7250));
   }

   #[test]
   fn rate_limit_fallback_is_bounded_and_never_early() {
      assert_eq!(retry_delay(&response("not json", vec![])), Duration::from_millis(10250));
      assert_eq!(retry_delay(&response(r#"{"retry_after":0.1}"#, vec![])), Duration::from_millis(1250));
      assert!(retry_delay(&response(r#"{"retry_after":300}"#, vec![])) > ACK_WAIT_BUDGET);
      assert!(retry_delay(&response(r#"{"retry_after":120}"#, vec![])) > ACK_WAIT_BUDGET);
   }
}
