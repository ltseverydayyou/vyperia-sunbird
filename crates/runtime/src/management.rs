use std::{collections::BTreeMap, sync::LazyLock};

use crate::{PluginInfo, PluginState};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum PluginFilter {
   All,
   Enabled,
   Disabled,
   Installed,
   Failed,
}

impl PluginFilter {
   pub const ALL: [Self; 5] = [
      Self::All,
      Self::Enabled,
      Self::Disabled,
      Self::Installed,
      Self::Failed,
   ];

   #[must_use]
   pub const fn label(self) -> &'static str {
      match self {
         Self::All => "All",
         Self::Enabled => "Enabled",
         Self::Disabled => "Disabled",
         Self::Installed => "Installed",
         Self::Failed => "Failed",
      }
   }

   #[must_use]
   pub const fn keeps(self, plugin: &PluginInfo) -> bool {
      match self {
         Self::All => true,
         Self::Enabled => matches!(plugin.state, PluginState::On),
         Self::Disabled => matches!(plugin.state, PluginState::Off),
         Self::Installed => plugin.installed,
         Self::Failed => matches!(plugin.state, PluginState::Failed(_)),
      }
   }
}

#[must_use]
pub fn category(name: &str) -> &'static str {
   static GROUPS: LazyLock<BTreeMap<String, String>> = LazyLock::new(|| {
      serde_json::from_str(include_str!("../../../vyperia/plugin-groups.json")).unwrap_or_default()
   });
   GROUPS.get(name).map_or("Tools", String::as_str)
}

#[must_use]
pub fn matches_query(name: &str, description: Option<&str>, query: &str) -> bool {
   let fold = |text: &str| text.to_lowercase().replace(['-', '_'], " ");
   let words = fold(query);
   if words.trim().is_empty() {
      return true;
   }
   let title = fold(name);
   let compact = title.replace(' ', "");
   let group = fold(category(name));
   let detail = description.map_or_else(String::new, fold);
   words.split_whitespace().all(|word| {
      title.contains(word) || compact.contains(word) || detail.contains(word) || group.contains(word)
   })
}

#[must_use]
pub fn android_limit(name: &str) -> Option<&'static str> {
   static LIMITS: LazyLock<BTreeMap<String, String>> = LazyLock::new(|| {
      serde_json::from_str(include_str!("../../../vyperia/android-limits.json")).unwrap_or_default()
   });
   LIMITS.get(name).map(String::as_str)
}

#[must_use]
pub fn confirm_reset(name: &str) -> bool {
   let Some(platform) = crate::platform() else { return false };
   let choices = [
      crate::ChoiceSpec { label: "Reset".to_owned(), icon: None, danger: true },
      crate::ChoiceSpec { label: "Cancel".to_owned(), icon: None, danger: false },
   ];
   let title = format!("Reset {name} settings?");
   matches!(platform.choose(Some(&title), Some("Restore the plugin's default settings."), &choices), Ok(Some(0)))
}

#[cfg(test)]
mod tests {
   use super::*;

   #[test]
   fn matches_plugin_words_and_compact_names() {
      assert!(matches_query("vyperia-message-logger", None, "MESSAGE LOGGER"));
      assert!(matches_query("vyperia-message-logger", None, "messagelogger"));
      assert!(!matches_query("vyperia-message-logger", None, "gateway missing"));
   }
}
