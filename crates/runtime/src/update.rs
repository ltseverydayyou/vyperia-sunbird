//! Tells the user when the site ships a newer Phoenix Unlock: a newer loader,
//! or plugin bundles that differ from the installed ones. The site publishes
//! both in `version.json` (`web/tools/bundle-plugins.ts`).
//!
//! Plugin updates download each changed `plugins/<name>.js`, or
//! `plugins/<name>.wasm` where `version.json` lists one in `wasm_plugins`,
//! verify its integrity against the platform release, and hot-reload it. A loader
//! update is the platform's ([`crate::Platform::update_loader`]).

use std::{
   collections::{
      BTreeMap,
      BTreeSet,
   },
   fs,
   io::{
      self,
      ErrorKind,
   },
   path::Path,
   sync::{
      Mutex,
      MutexGuard,
      PoisonError,
   },
   thread,
   time::{Duration, Instant},
};

use sha2::Digest;

use crate::{
   ChoiceSpec,
   Notice,
   atomic_file,
   permissions::{
      Permission,
      Permissions,
   },
};
/// This build's version, `<UTC commit date>-<short hash>` (`build.rs`).
pub const VERSION: &str = env!("PHOENIX_VERSION");
pub const SITE: &str = "https://github.com/ltseverydayyou/vyperia-sunbird/";
pub const ASSETS: &str =
   "https://ltseverydayyou.github.io/vyperia-sunbird/";
pub const DISCORD_BUILDS: &str =
   "https://ltseverydayyou.github.io/vyperia-sunbird/discord.json";

/// Where `bundle-plugins.ts` reads the version from the loader the site ships.
#[used]
static MARKER: &str = concat!("phoenix-version:", env!("PHOENIX_VERSION"), ";");

#[derive(Clone, serde::Deserialize)]
struct Site {
   loader:        String,
   #[serde(default)]
   loader_crcs:   BTreeMap<String, u32>,
   #[serde(default)]
   launcher_crcs: BTreeMap<String, u32>,
   plugins:       BTreeMap<String, u32>,
   #[serde(default)]
   wasm_plugins:  BTreeMap<String, u32>,
   #[serde(default)]
   target:        Option<String>,
   #[serde(default)]
   release:       Option<String>,
   #[serde(default)]
   sha256:        BTreeMap<String, String>,
   #[serde(default)]
   min_runtime:   BTreeMap<String, String>,
   #[serde(default)]
   catalog:       Vec<Listed>,
}

fn platform_feed() -> Option<&'static str> {
   match (std::env::consts::OS, std::env::consts::ARCH) {
      ("android", "aarch64") => Some("android-arm64"),
      ("android", "arm") => Some("android-armv7"),
      ("android", "x86_64") => Some("android-x86_64"),
      ("android", _) => Some("android-unsupported"),
      ("windows", "x86_64") => Some("windows-x86_64"),
      ("windows", "aarch64") => Some("windows-aarch64"),
      _ => None,
   }
}

fn feed_url(target: Option<&str>) -> String {
   match target {
      Some(target) => format!("{ASSETS}platforms/{target}/version.json"),
      None => format!("{ASSETS}version.json"),
   }
}

fn safe_asset(name: &str) -> bool {
   !name.is_empty()
      && !name.starts_with('.')
      && !name.contains("..")
      && name.bytes().all(|byte| {
         byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.')
      })
}

fn release_id(value: &str) -> bool {
   let parts: Vec<_> = value.split('.').collect();
   parts.len() == 3 && parts.iter().all(|part| {
      !part.is_empty() && part.len() <= 6 && part.bytes().all(|byte| byte.is_ascii_digit())
   })
}

fn fetch_site() -> Result<Site, String> {
   let target = platform_feed();
   let body = crate::fetch::get(&feed_url(target)).map_err(|err| err.to_string())?;
   let site = Site::parse(&body, target)?;
   if target.is_some() {
      remember_catalog_site(&site);
   }
   Ok(site)
}

const CATALOG_TTL: Duration = Duration::from_secs(300);

#[derive(Default)]
struct ManifestCache {
   entry: Option<(Instant, Site)>,
}

impl ManifestCache {
   fn get(&self, target: &str, now: Instant) -> Option<Site> {
      let (at, site) = self.entry.as_ref()?;
      (site.target.as_deref() == Some(target)
         && now.saturating_duration_since(*at) < CATALOG_TTL)
         .then(|| site.clone())
   }
}

static CATALOG_SITE: Mutex<ManifestCache> = Mutex::new(ManifestCache { entry: None });

fn remember_catalog_site(site: &Site) {
   CATALOG_SITE.lock().unwrap_or_else(PoisonError::into_inner).entry =
      Some((Instant::now(), site.clone()));
}

fn catalog_site() -> Result<Site, String> {
   if let Some(target) = platform_feed() {
      let cached = CATALOG_SITE.lock().unwrap_or_else(PoisonError::into_inner)
         .get(target, Instant::now());
      if let Some(site) = cached {
         return Ok(site);
      }
   }
   fetch_site()
}

impl Site {
   fn parse(body: &[u8], target: Option<&str>) -> Result<Self, String> {
      let site: Self = serde_json::from_slice(body).map_err(|err| format!("version.json: {err}"))?;
      if let Some(target) = target {
         if site.target.as_deref() != Some(target)
            || !site.release.as_deref().is_some_and(release_id)
            || !safe_asset(&site.loader)
            || site.catalog.is_empty()
         {
            return Err(format!("invalid release manifest for {target}"));
         }
         for asset in site.loader_crcs.keys().chain(site.launcher_crcs.keys()) {
            site.required_hash(asset)?;
         }
         let mut seen = BTreeSet::new();
         for row in &site.catalog {
            let (entries, extension) = match row.format {
               Format::Js => (&site.plugins, "js"),
               Format::Wasm => (&site.wasm_plugins, "wasm"),
            };
            if !seen.insert(&row.name) || !entries.contains_key(&row.name) {
               return Err(format!("invalid catalog entry {}", row.name));
            }
            site.required_hash(&format!("{}.{extension}", row.name))?;
         }
         for (entries, extension) in [(&site.plugins, "js"), (&site.wasm_plugins, "wasm")] {
            for name in entries.keys() {
               if !safe_asset(name) || !site.min_runtime.get(name).is_some_and(|min| safe_asset(min)) {
                  return Err(format!("missing or invalid runtime requirement for {name}"));
               }
               site.required_hash(&format!("{name}.{extension}"))?;
            }
         }
         if site.plugins.keys().any(|name| site.wasm_plugins.contains_key(name)) {
            return Err("duplicate plugin formats in version.json".to_owned());
         }
      }
      Ok(site)
   }

   fn required_hash(&self, asset: &str) -> Result<&str, String> {
      if safe_asset(asset)
         && let Some(hash) = self.sha256.get(asset)
         && hash.len() == 64
         && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
      {
         return Ok(hash);
      }
      Err(format!("missing SHA-256 for {asset}"))
   }

   fn requires_newer(&self, name: &str, version: &str) -> bool {
      self.min_runtime.get(name).is_some_and(|min| min.as_str() > version)
   }

   fn fetch(&self, asset: &str) -> Result<Vec<u8>, String> {
      let (Some(target), Some(release)) = (&self.target, &self.release) else {
         return Err("no platform release selected".to_owned());
      };
      let expected = self.required_hash(asset)?;
      let url = format!("{ASSETS}releases/{release}/platforms/{target}/plugins/{asset}");
      let bytes = crate::fetch::get(&url).map_err(|err| format!("download {asset}: {err}"))?;
      verify_sha256(asset, expected, &bytes)?;
      Ok(bytes)
   }
}

fn verify_sha256(asset: &str, expected: &str, bytes: &[u8]) -> Result<(), String> {
   if crate::hex(&sha2::Sha256::digest(bytes)).eq_ignore_ascii_case(expected) {
      return Ok(());
   }
   Err(format!("SHA-256 mismatch for {asset}"))
}

/// What the site has that this install lacks.
#[derive(Clone)]
pub struct Update {
   /// The site's version, when it is newer than [`VERSION`].
   pub loader:      Option<String>,
   /// Expected CRC-32 for each loader binary listed in `version.json`.
   pub loader_crcs: BTreeMap<String, u32>,
   /// Installed plugins whose code differs from the site's.
   pub plugins:     Vec<String>,
   /// Expected CRC-32 for each plugin in [`Self::plugins`].
   pub plugin_crcs: BTreeMap<String, u32>,
   /// The plugins in [`Self::plugins`] the site ships as components.
   pub wasm:        BTreeSet<String>,
   site:            Option<Site>,
}

/// A plugin the site offers, as `plugins/index.json` lists it.
#[derive(Clone, serde::Deserialize, serde::Serialize)]
pub struct Listed {
   pub name:        String,
   pub description: String,
   #[serde(default)]
   pub warning:     Option<String>,
   #[serde(default)]
   pub format:      Format,
}

/// How the site ships a plugin.
#[derive(Clone, Copy, Default, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
   #[default]
   Js,
   Wasm,
}

/// The site's plugin list, fetched when the install page first opens.
#[derive(Clone)]
pub enum Catalog {
   Unfetched,
   Loading,
   Loaded(Vec<Listed>),
   Failed(String),
}

static CATALOG: Mutex<Catalog> = Mutex::new(Catalog::Unfetched);
static FOUND: Mutex<Option<Update>> = Mutex::new(None);
/// The launchers' CRC-32s from the last `version.json`, kept apart from
/// [`FOUND`] since a launcher refresh alone is no update to tell anyone about.
static LAUNCHERS: Mutex<BTreeMap<String, u32>> = Mutex::new(BTreeMap::new());
static ACTIVE_FEED: Mutex<Option<Site>> = Mutex::new(None);
static PROGRESS: Mutex<Progress> = Mutex::new(Progress::Idle);

/// How far a plugin update got.
enum Outcome {
   Installed,
   /// The user kept the running copy over an update that adds these.
   Declined(Vec<Permission>),
}

/// Asks whether `plugin`'s update may also reach what it `adds`, in the
/// platform's in-app dialog, which leaves Discord usable while it waits. No
/// way to ask, or no answer, keeps the running copy.
fn allowed(plugin: &str, adds: &[Permission]) -> bool {
   let Some(platform) = crate::platform() else {
      return false;
   };
   let reach = adds
      .iter()
      .map(|permission| format!("{} ({})", permission.label(), permission.summary()))
      .collect::<Vec<_>>()
      .join(", ");
   let message = format!(
      "The update for {plugin} also asks for {reach}. Allow it only if you trust {plugin}, or it \
       keeps running the copy you have."
   );
   let option = |label: &str, danger| {
      ChoiceSpec {
         label: label.to_owned(),
         icon: None,
         danger,
      }
   };
   let picked = platform.choose(
      Some(&format!("Allow {plugin}'s update?")),
      Some(&message),
      &[option("Allow and Update", true), option("Not Now", false)],
   );
   log::info!("{plugin}'s update asks for {adds:?}: {picked:?}");
   matches!(picked, Ok(Some(0)))
}

/// What the one update slot is doing. Only a [`Slot`] leaves `Idle`.
enum Progress {
   Idle,
   Running(String),
   Finished(String),
}

/// The claim on the update slot. Dropping it releases the slot, with the line
/// [`Slot::finish`] left or none.
#[must_use]
pub struct Slot {
   result: Option<String>,
}

impl Slot {
   /// Shows `step` while the update runs.
   pub fn step(&self, step: impl Into<String>) {
      *progress() = Progress::Running(step.into());
      crate::refresh_settings();
   }

   /// Releases the slot with `result` shown.
   pub fn finish(mut self, result: Option<String>) {
      self.result = result;
   }
}

impl Drop for Slot {
   fn drop(&mut self) {
      *progress() = self
         .result
         .take()
         .map_or(Progress::Idle, Progress::Finished);
      crate::refresh_settings();
   }
}

fn progress() -> MutexGuard<'static, Progress> {
   PROGRESS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Claims the update slot showing `step`. `None` when an update already runs.
pub fn begin(step: impl Into<String>) -> Option<Slot> {
   let mut progress = progress();
   if matches!(*progress, Progress::Running(_)) {
      return None;
   }
   *progress = Progress::Running(step.into());
   drop(progress);
   crate::refresh_settings();
   Some(Slot { result: None })
}

/// The update the last check found, if any.
pub fn found() -> Option<Update> {
   FOUND.lock().unwrap_or_else(PoisonError::into_inner).clone()
}

/// The step the running update shows, or the line the last one left.
#[must_use]
pub fn status() -> Option<String> {
   match &*progress() {
      Progress::Idle => None,
      Progress::Running(line) | Progress::Finished(line) => Some(line.clone()),
   }
}

/// Whether an update holds the slot.
#[must_use]
pub fn busy() -> bool {
   matches!(*progress(), Progress::Running(_))
}

pub fn catalog() -> Catalog {
   CATALOG
      .lock()
      .unwrap_or_else(PoisonError::into_inner)
      .clone()
}

/// Fetches the site's plugin list in the background, unless it is loaded or
/// on its way. A failed fetch is retried on the next call.
pub fn fetch_catalog() {
   load_catalog(false);
}

pub fn refresh_catalog() {
   CATALOG_SITE.lock().unwrap_or_else(PoisonError::into_inner).entry = None;
   load_catalog(true);
}

fn load_catalog(force: bool) {
   {
      let mut catalog = CATALOG.lock().unwrap_or_else(PoisonError::into_inner);
      if matches!(*catalog, Catalog::Loading) || (!force && matches!(*catalog, Catalog::Loaded(_))) {
         return;
      }
      *catalog = Catalog::Loading;
   }
   crate::refresh_settings();
   thread::spawn(|| {
      if let Some(target) = platform_feed() {
         let scoped = fetch_platform_catalog(target);
         *CATALOG.lock().unwrap_or_else(PoisonError::into_inner) = scoped;
         crate::refresh_settings();
         return;
      }
      let cache = crate::state().map(|state| state.home.join("vyperia-catalog.json"));
      let fetched = crate::fetch::get(&format!("{ASSETS}plugins/index.json"))
         .map_err(|err| err.to_string())
         .and_then(|body| {
            let listed = serde_json::from_slice::<Vec<Listed>>(&body)
               .map_err(|err| err.to_string())?;
            if listed.is_empty() {
               return Err("empty plugin catalog".to_owned());
            }
            if let Some(path) = &cache
               && let Err(err) = atomic_file::replace(path, &body)
            {
               log::info!("plugin catalog cache: {err}");
            }
            Ok(listed)
         })
         .or_else(|err| {
            log::info!("plugin catalog network: {err}");
            cache
               .and_then(|path| fs::read(path).ok())
               .and_then(|body| serde_json::from_slice::<Vec<Listed>>(&body).ok())
               .filter(|listed| !listed.is_empty())
               .ok_or(err)
         });
      *CATALOG.lock().unwrap_or_else(PoisonError::into_inner) = match fetched {
         Ok(listed) => Catalog::Loaded(listed),
         Err(err) => {
            log::info!("plugin list: {err}");
            Catalog::Failed(err)
         },
      };
      crate::refresh_settings();
   });
}

fn fetch_platform_catalog(target: &str) -> Catalog {
   let cache = crate::state().map(|state| state.home.join(format!("catalog-{target}.json")));
   let result = crate::fetch::get(&feed_url(Some(target)))
      .map_err(|err| err.to_string())
      .and_then(|body| {
         let site = Site::parse(&body, Some(target))?;
         remember_catalog_site(&site);
         if let Some(path) = &cache
            && let Err(err) = atomic_file::replace(path, &body)
         {
            log::warn!("platform catalog cache: {err}");
         }
         Ok(site)
      })
      .or_else(|err| {
         cache
            .and_then(|path| fs::read(path).ok())
            .and_then(|body| Site::parse(&body, Some(target)).ok())
            .ok_or(err)
      });
   match result {
      Ok(site) => Catalog::Loaded(site.catalog),
      Err(err) => Catalog::Failed(err),
   }
}

/// Installs a plugin the site lists.
pub fn install_listed(name: &str) -> Result<crate::installer::Installed, crate::Error> {
   if platform_feed().is_some() {
      return install_from_platform(name, |_| {});
   }
   if let Some(version) = found().and_then(|update| update.loader) {
      return Err(crate::Error::LoaderOutdated { version });
   }
   let wasm = matches!(catalog(), Catalog::Loaded(listed) if listed
      .iter()
      .any(|plugin| plugin.name == name && plugin.format == Format::Wasm));
   let extension = if wasm { "wasm" } else { "js" };
   crate::install(&format!("{ASSETS}plugins/{name}.{extension}"))
}

#[derive(Clone)]
pub struct CatalogActivity {
   pub name: String,
   pub phase: &'static str,
}

static CATALOG_INSTALL: Mutex<Option<CatalogActivity>> = Mutex::new(None);

pub fn catalog_activity() -> Option<CatalogActivity> {
   CATALOG_INSTALL.lock().unwrap_or_else(PoisonError::into_inner).clone()
}

fn catalog_phase(phase: &'static str, slot: &Slot, name: &str) {
   if let Some(active) = CATALOG_INSTALL.lock().unwrap_or_else(PoisonError::into_inner).as_mut() {
      if active.phase == phase {
         return;
      }
      active.phase = phase;
   }
   slot.step(format!("{phase} {name}..."));
}

struct CatalogInstall;

impl Drop for CatalogInstall {
   fn drop(&mut self) {
      *CATALOG_INSTALL.lock().unwrap_or_else(PoisonError::into_inner) = None;
      crate::refresh_settings();
   }
}

pub fn install_listed_async(name: String) {
   let started = start_catalog_job(name, |name, slot| {
      let began = Instant::now();
      let result = if platform_feed().is_some() {
         install_from_platform(name, |phase| catalog_phase(phase, slot, name))
      } else {
         install_listed(name)
      };
      match result {
         Ok(installed) => {
            log::info!("catalog: {installed} in {:?}", began.elapsed());
            installed.to_string()
         },
         Err(err) => {
            log::warn!("catalog: install {name}: {err}");
            format!("Install failed: {err}")
         },
      }
   });
   match started {
      Ok(true) => {},
      Ok(false) => crate::toast("Another plugin installation or update is in progress"),
      Err(err) => {
         log::error!("catalog install worker: {err}");
         crate::toast("Could not start plugin installation");
      },
   }
}

fn start_catalog_job(
   name: String,
   work: impl FnOnce(&str, &Slot) -> String + Send + 'static,
) -> io::Result<bool> {
   // Claim the activity first; never hold its lock across a redraw.
   {
      let mut active = CATALOG_INSTALL.lock().unwrap_or_else(PoisonError::into_inner);
      if active.is_some() {
         return Ok(false);
      }
      *active = Some(CatalogActivity { name: name.clone(), phase: "Downloading" });
   }
   let guard = CatalogInstall;
   let Some(slot) = begin(format!("Downloading {name}...")) else {
      return Ok(false);
   };
   thread::Builder::new().name("sunbird-catalog-install".to_owned()).spawn(move || {
      let message = work(&name, &slot);
      drop(guard);
      slot.finish(Some(message.clone()));
      crate::toast(&message);
   })?;
   Ok(true)
}

fn install_from_platform(
   name: &str,
   phase: impl Fn(&'static str),
) -> Result<crate::installer::Installed, crate::Error> {
   let err = |message| crate::Error::CatalogInstall { name: name.to_owned(), message };
   let site = catalog_site().map_err(err)?;
   let row = site.catalog.iter().find(|row| row.name == name)
      .ok_or_else(|| err("plugin is not listed for this platform".to_owned()))?;
   if site.requires_newer(name, VERSION) {
      return Err(crate::Error::LoaderOutdated { version: site.min_runtime[name].clone() });
   }
   let asset = format!("{name}.{}", if row.format == Format::Wasm { "wasm" } else { "js" });
   phase("Downloading");
   let began = Instant::now();
   let bytes = site.fetch(&asset).map_err(err)?;
   log::info!("catalog: downloaded {asset} ({} bytes) in {:?}", bytes.len(), began.elapsed());
   phase("Verifying");
   let fetched = decode_plugin(row.format, bytes).map_err(err)?;
   let adds = vet(name, &fetched).map_err(err)?;
   if !adds.is_empty() {
      phase("Awaiting permission");
      if !allowed(name, &adds) {
         return Err(err("kept the current plugin permissions".to_owned()));
      }
   }
   phase("Installing");
   let bytes = match fetched {
      Fetched::Js(source) => source.into_bytes(),
      Fetched::Wasm(bytes) => bytes,
   };
   crate::add(name.to_owned(), bytes, &asset)
}

/// Whether a plugin that needs loader `min_sunbird` is held back on this one.
/// Versions are `<UTC date>-<hash>`, which sort by date first as strings.
#[must_use]
pub fn outdated(min_sunbird: &str) -> bool {
   min_sunbird > VERSION
}

fn loader_asset() -> Option<&'static str> {
   match (std::env::consts::OS, std::env::consts::ARCH) {
      ("windows", "x86_64") => Some("phoenix-windows-x86_64.dll"),
      ("windows", "aarch64") => Some("phoenix-windows-aarch64.dll"),
      ("linux", "x86_64") => Some("libphoenix-linux-x86_64.so"),
      ("linux", "aarch64") => Some("libphoenix-linux-aarch64.so"),
      ("macos", "x86_64") => Some("libphoenix-macos-x86_64.dylib"),
      ("macos", "aarch64") => Some("libphoenix-macos-arm64.dylib"),
      ("android", "aarch64") => Some("libphoenix-android-arm64.so"),
      ("android", "arm") => Some("libphoenix-android-armv7.so"),
      ("android", "x86_64") => Some("libphoenix-android-x86_64.so"),
      ("ios", "aarch64") => Some("libphoenix-ios.dylib"),
      _ => None,
   }
}

/// Asks the site what this install lacks, and remembers it for [`found`].
/// `None` means up to date.
fn query() -> Result<Option<Update>, String> {
   let site = fetch_site()?;
   let loader = (site.loader.as_str() > VERSION
      && loader_asset().is_some_and(|asset| site.loader_crcs.contains_key(asset)))
   .then(|| site.loader.clone());
   let updates_loader = crate::platform().is_some_and(<dyn crate::Platform>::updates_loader);
   // Plugins come along with an in-app loader update, so one tap brings both. Elsewhere the
   // site's plugins would run on this older loader, so they wait for the new one.
   let plugins_wait = loader.is_some() && !updates_loader;
   let mut plugins = Vec::new();
   let mut plugin_crcs = BTreeMap::new();
   let mut wasm = BTreeSet::new();
   let running = if plugins_wait {
      Vec::new()
   } else {
      crate::plugins()
   };
   for plugin in running {
      if site.requires_newer(&plugin.name, loader.as_deref().unwrap_or(VERSION)) {
         continue;
      }
      let component = site.wasm_plugins.get(&plugin.name);
      // A site that lists only the JS build predates the component, so a
      // running component never goes back to it.
      if component.is_none() && crate::runs_wasm(&plugin.name) {
         continue;
      }
      let Some(&crc) = component.or_else(|| site.plugins.get(&plugin.name)) else {
         continue;
      };
      if crate::code_crc(&plugin.name).is_none_or(|running| running == crc) {
         continue;
      }
      if component.is_some() {
         wasm.insert(plugin.name.clone());
      }
      plugin_crcs.insert(plugin.name.clone(), crc);
      plugins.push(plugin.name);
   }
   *LAUNCHERS.lock().unwrap_or_else(PoisonError::into_inner) = site.launcher_crcs.clone();
   let loader_crcs = site.loader_crcs.clone();
   let scoped = site.target.is_some().then_some(site);
   *ACTIVE_FEED.lock().unwrap_or_else(PoisonError::into_inner) = scoped.clone();
   let update = (loader.is_some() || !plugins.is_empty()).then_some(Update {
      loader,
      loader_crcs,
      plugins,
      plugin_crcs,
      wasm,
      site: scoped,
   });
   FOUND
      .lock()
      .unwrap_or_else(PoisonError::into_inner)
      .clone_from(&update);
   crate::refresh_settings();
   Ok(update)
}

/// Asks the site on this thread, for callers that act on the answer right
/// away. `Ok(None)` means up to date.
pub fn check_blocking() -> Result<Option<Update>, String> {
   query()
}

/// The desktop launchers' CRC-32s from the last check, empty before one.
#[must_use]
pub fn launcher_crcs() -> BTreeMap<String, u32> {
   LAUNCHERS
      .lock()
      .unwrap_or_else(PoisonError::into_inner)
      .clone()
}

/// Downloads `plugins/<asset>` and checks that it starts with `magic` and
/// has CRC-32 `expected_crc`, for files `version.json` lists without a
/// version marker (the desktop launchers).
pub fn download_verified(asset: &str, magic: &[u8], expected_crc: u32) -> Result<Vec<u8>, String> {
   let bytes = if platform_feed().is_some() {
      let site = ACTIVE_FEED.lock().unwrap_or_else(PoisonError::into_inner)
         .clone().ok_or_else(|| "no verified platform manifest".to_owned())?;
      site.fetch(asset)?
   } else {
      fetch_asset(asset)?
   };
   verify_asset(asset, magic, expected_crc, &bytes)?;
   Ok(bytes)
}

fn fetch_asset(asset: &str) -> Result<Vec<u8>, String> {
   crate::fetch::get(&format!("{ASSETS}plugins/{asset}"))
      .map_err(|err| format!("download {asset}: {err}"))
}

fn verify_asset(asset: &str, magic: &[u8], expected: u32, bytes: &[u8]) -> Result<(), String> {
   if !bytes.starts_with(magic) {
      return Err(format!("the downloaded {asset} is not what the site lists"));
   }
   check_crc(asset, expected, bytes)
}

fn check_crc(asset: &str, expected: u32, bytes: &[u8]) -> Result<(), String> {
   let actual = crc32fast::hash(bytes);
   if actual != expected {
      return Err(format!(
         "CRC mismatch for {asset} (got {actual:#x}, expected {expected:#x})"
      ));
   }
   Ok(())
}

/// Downloads loader `asset` for `version` and checks that it starts with
/// `magic` (the platform's executable header) and passes [`verify_loader`].
pub fn download_loader(
   asset: &str,
   magic: &[u8],
   version: &str,
   update: &Update,
) -> Result<Vec<u8>, String> {
   let bytes = if let Some(site) = &update.site {
      site.fetch(asset)?
   } else {
      fetch_asset(asset)?
   };
   if !bytes.starts_with(magic) {
      return Err(format!("the downloaded {asset} is not a loader binary"));
   }
   verify_loader(asset, version, &bytes, update)?;
   Ok(bytes)
}

/// Downloads the loader listed for this device, including its exact version and SHA-256.
pub fn download_current_loader(asset: &str, magic: &[u8]) -> Result<Vec<u8>, String> {
   let site = fetch_site()?;
   let version = site.loader.clone();
   let update = Update {
      loader: None,
      loader_crcs: site.loader_crcs.clone(),
      plugins: Vec::new(),
      plugin_crcs: BTreeMap::new(),
      wasm: BTreeSet::new(),
      site: site.target.is_some().then_some(site),
   };
   download_loader(asset, magic, &version, &update)
}

/// Asks the site in the background. Failures (offline) are only logged.
pub fn check() {
   thread::spawn(check_and_notify);
}

/// [`query`], logging when it finds nothing.
fn query_logged() -> Result<Option<Update>, String> {
   let answer = query();
   match &answer {
      Ok(Some(_)) => {},
      Ok(None) => log::info!("up to date ({VERSION})"),
      Err(err) => log::info!("update check: {err}"),
   }
   answer
}

fn announce(update: &Update) {
   log::info!(
      "update available: loader {:?}, plugins {:?}",
      update.loader,
      update.plugins
   );
   if let Some(platform) = crate::platform() {
      platform.notify(Notice::UpdateAvailable(update));
   }
}

/// [`check`] on this thread, for callers with more to do once it answers.
pub fn check_and_notify() {
   let Ok(Some(update)) = query_logged() else {
      return;
   };
   let restored = restore_permissions(&update);
   if !restored.is_empty() {
      log::info!("restored permissions of {restored:?}");
      forget_updated(&restored);
      if let Some(platform) = crate::platform() {
         platform.notify(Notice::PluginsUpdated(&restored));
      }
   }
   if let Some(update) = found() {
      announce(&update);
   }
}

/// Checks the site on demand for a user click, updating status and showing a
/// toast on completion.
pub fn check_now() {
   let Some(slot) = begin("Checking for updates...") else {
      log::info!("update check: already running");
      crate::toast("Update check already in progress...");
      return;
   };
   thread::spawn(move || {
      match query_logged() {
         Ok(Some(update)) => {
            drop(slot);
            announce(&update);
         },
         Ok(None) => {
            slot.finish(Some(format!("Sunbird {VERSION} is up to date.")));
            crate::toast("Sunbird is up to date");
         },
         Err(err) => {
            let msg = format!("Update check failed: {err}");
            slot.finish(Some(msg.clone()));
            crate::toast(&msg);
         },
      }
   });
}

/// Checks the site again and applies what this install lacks.
///
/// Updates changed plugins over-the-air first (hot-reloading them live), then
/// runs the in-app APK self-updater if a newer loader is available.
pub fn apply() {
   let Some(slot) = begin("Checking for updates...") else {
      log::info!("update apply: already running");
      crate::toast("Update already in progress...");
      return;
   };
   thread::spawn(move || {
      // The last check ran when Discord started, and the site may have shipped
      // since, so what it found can be out of date by the time this runs.
      let update = query().unwrap_or_else(|err| {
         log::info!("update apply: {err}, using the last check");
         found()
      });
      let Some(update) = update else {
         log::info!("update apply: up to date ({VERSION})");
         drop(slot);
         crate::toast("Sunbird is up to date");
         return;
      };
      // The site's plugins are built against its loader and can call API this
      // one lacks, so with a loader update they wait in `plugins.next/` for it.
      if let Some(version) = &update.loader
         && let Some(platform) = crate::platform()
      {
         if platform.updates_loader() {
            platform.update_loader(slot, version, &update);
            return;
         }
         let msg = format!(
            "Sunbird {version} is available, {}.",
            platform.loader_update_hint()
         );
         slot.finish(Some(msg.clone()));
         crate::toast(&msg);
         return;
      }
      let mut updated_plugins = Vec::new();
      let mut failed = Vec::new();
      let mut declined = Vec::new();
      if !update.plugins.is_empty() {
         slot.step(format!(
            "Updating {} plugin{}...",
            update.plugins.len(),
            if update.plugins.len() == 1 { "" } else { "s" }
         ));
         for name in &update.plugins {
            let installed = download(name, &update)
               .and_then(|fetched| install_update(name, fetched, |adds| allowed(name, adds)));
            match installed {
               Ok(Outcome::Installed) => {
                  log::info!("ota updated plugin {name}");
                  updated_plugins.push(name.clone());
               },
               Ok(Outcome::Declined(_)) => declined.push(name.clone()),
               Err(err) => {
                  log::error!("ota update {name} failed: {err}");
                  failed.push(format!("{name}: {err}"));
               },
            }
         }
         forget_updated(&updated_plugins);
      }

      // A failed plugin used to go unreported whenever the loader update below
      // still had to run, since only `update.loader.is_none()` printed it.
      // The slot is released either way, and the failure keeps its line.
      let mut lines = Vec::new();
      if !failed.is_empty() {
         let msg = format!("Plugin update failed: {}", failed.join("; "));
         log::error!("{msg}");
         crate::toast(&msg);
         lines.push(msg);
      }
      if !declined.is_empty() {
         lines.push(format!(
            "Kept the current {}, Update asks again",
            declined.join(", ")
         ));
      }
      slot.finish((!lines.is_empty()).then(|| lines.join(". ")));
      if !updated_plugins.is_empty()
         && let Some(platform) = crate::platform()
      {
         platform.notify(Notice::PluginsUpdated(&updated_plugins));
      }
   });
}

pub fn apply_plugin(name: String) {
   let Some(slot) = begin(format!("Checking {name}…")) else {
      crate::toast("An update is already in progress");
      return;
   };
   thread::spawn(move || {
      let result = query().and_then(|pending| {
         let Some(update) = pending else {
            return Ok(None);
         };
         if let Some(version) = &update.loader {
            return Err(format!("Update Sunbird to {version} first"));
         }
         if !update.plugins.contains(&name) {
            return Ok(None);
         }
         slot.step(format!("Updating {name}…"));
         let fetched = download(&name, &update)?;
         install_update(&name, fetched, |adds| allowed(&name, adds)).map(Some)
      });
      let message = match result {
         Ok(Some(Outcome::Installed)) => {
            forget_updated(std::slice::from_ref(&name));
            format!("Updated {name}")
         },
         Ok(Some(Outcome::Declined(_))) => format!("Kept the current {name}"),
         Ok(None) => format!("{name} is up to date"),
         Err(error) => format!("{name}: {error}"),
      };
      slot.finish(Some(message.clone()));
      crate::toast(&message);
   });
}

/// Drops `updated` from what [`found`] still offers.
fn forget_updated(updated: &[String]) {
   let mut guard = FOUND.lock().unwrap_or_else(PoisonError::into_inner);
   if let Some(pending) = guard.as_mut() {
      pending.plugins.retain(|name| !updated.contains(name));
      pending
         .plugin_crcs
         .retain(|name, _| !updated.contains(name));
      pending.wasm.retain(|name| !updated.contains(name));
      if pending.loader.is_none() && pending.plugins.is_empty() {
         *guard = None;
      }
   }
}

/// Copies from before the `@permissions` line load with no permissions, so an
/// update that declares some installs at launch instead of waiting for a tap.
fn restore_permissions(update: &Update) -> Vec<String> {
   if update.loader.is_some() {
      return Vec::new();
   }
   let declares = |source: &str| {
      source
         .parse::<Permissions>()
         .is_ok_and(|permissions| !permissions.declared().is_empty())
   };
   let mut restored = Vec::new();
   for name in update
      .plugins
      .iter()
      .filter(|name| !update.wasm.contains(*name))
   {
      if crate::source(name).is_none_or(|source| declares(&source)) {
         continue;
      }
      let installed = download(name, update).and_then(|fetched| {
         if !matches!(&fetched, Fetched::Js(source) if declares(source)) {
            return Ok(false);
         }
         install_update(name, fetched, |_| false)
            .map(|outcome| matches!(outcome, Outcome::Installed))
      });
      match installed {
         Ok(true) => restored.push(name.clone()),
         Ok(false) => {},
         Err(err) => log::error!("restoring {name}'s permissions failed: {err}"),
      }
   }
   restored
}

/// A plugin as the site ships it.
enum Fetched {
   Js(String),
   Wasm(Vec<u8>),
}

fn decode_plugin(format: Format, bytes: Vec<u8>) -> Result<Fetched, String> {
   let component = bytes.starts_with(crate::WASM_MAGIC);
   match format {
      Format::Wasm if component => Ok(Fetched::Wasm(bytes)),
      Format::Js if !component => String::from_utf8(bytes)
         .map(Fetched::Js)
         .map_err(|err| format!("invalid UTF-8: {err}")),
      _ => Err("downloaded plugin format differs from the platform manifest".to_owned()),
   }
}

/// Downloads `name` in the form `update` lists it.
fn download(name: &str, update: &Update) -> Result<Fetched, String> {
   let crc = update.plugin_crcs.get(name).copied();
   let wasm = update.wasm.contains(name);
   if let Some(site) = &update.site {
      let asset = format!("{name}.{}", if wasm { "wasm" } else { "js" });
      let bytes = site.fetch(&asset)?;
      return decode_plugin(if wasm { Format::Wasm } else { Format::Js }, bytes);
   }
   if wasm {
      return download_component(name, crc).map(Fetched::Wasm);
   }
   download_plugin(name, crc).map(Fetched::Js)
}

/// Installs `fetched` as plugin `name`, asking `allow` first when it reaches
/// past what the user agreed to.
fn install_update(
   name: &str,
   fetched: Fetched,
   allow: impl FnOnce(&[Permission]) -> bool,
) -> Result<Outcome, String> {
   if let Fetched::Js(source) = &fetched
      && let Some(min) = crate::Header::from(source.as_str()).min_sunbird
      && outdated(&min)
   {
      return Err(format!("needs Sunbird {min}, update Sunbird first"));
   }
   let adds = vet(name, &fetched)?;
   if !adds.is_empty() && !allow(&adds) {
      return Ok(Outcome::Declined(adds));
   }
   match fetched {
      Fetched::Js(source) => crate::save_source(name, source),
      Fetched::Wasm(bytes) => crate::save_wasm(name, bytes),
   }
   .map_err(|err| err.to_string())?;
   Ok(Outcome::Installed)
}

/// What `fetched` as plugin `name` adds past [`same_reach`].
fn vet(name: &str, fetched: &Fetched) -> Result<Vec<Permission>, String> {
   let newer = match fetched {
      Fetched::Js(source) => {
         source
            .parse::<Permissions>()
            .map_err(|err| err.to_string())?
      },
      Fetched::Wasm(bytes) => crate::component_reach(name, bytes).map_err(|err| err.to_string())?,
   };
   Ok(same_reach(name, &newer))
}

/// What an update declares past the running copy and the bundled one, since
/// the user agreed only to what those reach. A running JS copy that declares
/// nothing was installed before the `@permissions` line, so its update takes
/// what it declares.
fn same_reach(name: &str, newer: &Permissions) -> Vec<Permission> {
   let Some(current) = crate::reach(name) else {
      return Vec::new();
   };
   let parse = |copy: &str| {
      copy
         .parse::<Permissions>()
         .unwrap_or_else(|_| Permissions::Declared(BTreeSet::new()))
   };
   if current.declared().is_empty() && !crate::runs_wasm(name) {
      return Vec::new();
   }
   let mut added = current.widened(newer);
   if let Some(bundled) = crate::bundled_source(name) {
      let past_bundled = parse(&bundled).widened(newer);
      added.retain(|permission| past_bundled.contains(permission));
   }
   added
}

/// Verifies a downloaded loader binary against its exact embedded version
/// marker and the CRC-32 published for `asset` in `version.json`.
pub fn verify_loader(
   asset: &str,
   version: &str,
   bytes: &[u8],
   update: &Update,
) -> Result<(), String> {
   let marker = format!("phoenix-version:{version};");
   if !bytes
      .windows(marker.len())
      .any(|window| window == marker.as_bytes())
   {
      return Err(format!("missing version marker for {version}"));
   }
   let expected = update
      .loader_crcs
      .get(asset)
      .copied()
      .ok_or_else(|| format!("missing CRC-32 for {asset} in version.json"))?;
   check_crc(asset, expected, bytes)
}

/// The site's `plugins/<name>.js`, checked against its CRC-32.
pub fn download_plugin(name: &str, expected_crc: Option<u32>) -> Result<String, String> {
   let asset = format!("{name}.js");
   let bytes = fetch_asset(&asset)?;
   if let Some(expected) = expected_crc {
      check_crc(&asset, expected, &bytes)?;
   }
   String::from_utf8(bytes).map_err(|err| format!("invalid UTF-8: {err}"))
}

/// The site's `plugins/<name>.wasm`, checked against its CRC-32.
fn download_component(name: &str, expected_crc: Option<u32>) -> Result<Vec<u8>, String> {
   let asset = format!("{name}.wasm");
   let expected = expected_crc.ok_or_else(|| format!("{asset}: version.json lists no CRC-32"))?;
   download_verified(&asset, crate::WASM_MAGIC, expected)
}


#[cfg(target_os = "android")]
pub(crate) fn recover_android_bundles(home: &Path, bundled: &[crate::Plugin]) {
   const WINDOWS: &[(&str, &str, &str)] = &[
      ("vyperia-pin-dms", "wasm", "497626a7e90455b57bf9692b6a44e630ee4f02b0d39285dbff4ac38a1e017f79"),
      ("vyperia-platform-indicators", "js", "ce980e1de4faf67da01a2cd34d1aa33c4bcbb36d87748c24280c4ab22716f3ec"),
      ("vyperia-quick-delete", "js", "8915a23df53733aa6a53fe3cce229c889263ea1b439798a0d7c5ddfcff2c31a0"),
   ];
   for &(name, format, digest) in WINDOWS {
      let Some(bundle) = bundled.iter().find(|bundle| bundle.name == name) else {
         continue;
      };
      let bytes = match (&bundle.code, format) {
         (crate::Code::Js(source), "js") => source.as_bytes(),
         (crate::Code::Wasm(bytes), "wasm") => bytes.as_slice(),
         _ => continue,
      };
      if verify_sha256(name, digest, bytes).is_ok() {
         continue;
      }
      let file = format!("{name}.{format}");
      let path = home.join("plugins").join(&file);
      let Ok(installed) = fs::read(&path) else {
         continue;
      };
      if verify_sha256(name, digest, &installed).is_err() {
         continue;
      }
      let backup = home.join("plugin-recovery").join("windows-0.1.6").join(&file);
      if let Some(parent) = backup.parent()
         && let Err(error) = fs::create_dir_all(parent)
            .and_then(|()| atomic_file::replace(&backup, &installed))
            .and_then(|()| fs::remove_file(&path))
      {
         log::warn!("could not restore the Android build of {name}: {error}");
      }
   }
}

/// Where plugins for a loader not installed yet wait, with that loader's
/// version in [`STAGED_FOR`].
const STAGED: &str = "plugins.next-platform";
const STAGED_FOR: &str = "loader";

/// Downloads `update`'s plugins into `STAGED` for loader `version`, and
/// returns the ones that failed. A failed one stays as it is, and the next
/// check offers it again.
#[must_use]
pub fn stage_plugins(version: &str, update: &Update) -> Vec<String> {
   let Some(state) = crate::state() else {
      return vec!["runtime not started".to_owned()];
   };
   let dir = state.home.join(STAGED);
   if let Err(err) = fs::remove_dir_all(&dir)
      && err.kind() != ErrorKind::NotFound
   {
      log::error!("resetting staged plugins: {}: {err}", dir.display());
      return vec![format!("reset {}: {err}", dir.display())];
   }
   if let Err(err) = fs::create_dir_all(&dir) {
      log::error!("staging plugins: {}: {err}", dir.display());
      return vec![format!("create {}: {err}", dir.display())];
   }
   let mut failed = Vec::new();
   for name in &update.plugins {
      let staged = download(name, update).and_then(|fetched| {
         // The user is asked about it at the next Update this loader runs.
         let adds = vet(name, &fetched)?;
         if !adds.is_empty() {
            return Ok(Outcome::Declined(adds));
         }
         let (file, bytes) = match &fetched {
            Fetched::Js(source) => (format!("{name}.js"), source.as_bytes()),
            Fetched::Wasm(bytes) => (format!("{name}.wasm"), bytes.as_slice()),
         };
         atomic_file::replace(&dir.join(file), bytes).map_err(|err| err.to_string())?;
         Ok(Outcome::Installed)
      });
      match staged {
         Ok(Outcome::Installed) => log::info!("staged plugin {name} for {version}"),
         Ok(Outcome::Declined(adds)) => log::info!("not staging {name}, it asks for {adds:?}"),
         Err(err) => {
            log::error!("staging {name} failed: {err}");
            failed.push(format!("{name}: {err}"));
         },
      }
   }
   if let Err(err) = atomic_file::replace(&dir.join(STAGED_FOR), version.as_bytes()) {
      log::error!("staging plugins: {err}");
      failed.push(format!("write stage marker: {err}"));
   }
   failed
}

/// A local edit or uninstall supersedes a staged update, including one
/// retained after a failed startup adoption.
pub fn discard_staged(home: &Path, name: &str) -> Result<(), crate::Error> {
   for extension in ["js", "wasm"] {
      let path = home.join(STAGED).join(format!("{name}.{extension}"));
      remove_if_exists(&path).map_err(crate::io_error(&path))?;
   }
   Ok(())
}

fn remove_if_exists(path: &Path) -> io::Result<()> {
   match fs::remove_file(path) {
      Err(err) if err.kind() != ErrorKind::NotFound => Err(err),
      _ => Ok(()),
   }
}

/// Moves the plugins staged for this loader, or an older one, into `plugins`.
/// Plugins staged for a newer loader, whose install was not finished, wait.
pub fn adopt_staged(home: &Path, plugins: &Path) {
   let dir = home.join(STAGED);
   let version = match fs::read_to_string(dir.join(STAGED_FOR)) {
      Ok(version) => version,
      Err(err) if err.kind() == ErrorKind::NotFound => return,
      Err(err) => {
         log::error!("reading staged plugin version: {err}");
         return;
      },
   };
   let version = version.trim();
   if version.is_empty() || version > VERSION {
      return;
   }
   if let Err(err) = fs::create_dir_all(plugins) {
      log::error!("staged plugins: {}: {err}", plugins.display());
      return;
   }
   let entries = match fs::read_dir(&dir) {
      Ok(entries) => entries,
      Err(err) => {
         log::error!("reading staged plugins: {err}");
         return;
      },
   };
   let mut failed = false;
   for entry in entries {
      let entry = match entry {
         Ok(entry) => entry,
         Err(err) => {
            log::error!("reading staged plugin: {err}");
            failed = true;
            continue;
         },
      };
      let path = entry.path();
      let Some(component) = path.extension().and_then(|extension| {
         match extension.to_str()? {
            "js" => Some(false),
            "wasm" => Some(true),
            _ => None,
         }
      }) else {
         continue;
      };
      let moved = entry.file_type().and_then(|kind| {
         if !kind.is_file() {
            return Err(io::Error::new(ErrorKind::InvalidData, "not a regular file"));
         }
         fs::rename(&path, plugins.join(entry.file_name()))?;
         // The component replaces the plugin's JS build, which would otherwise
         // stay on disk.
         if component {
            let js = plugins.join(path.with_extension("js").file_name().unwrap_or_default());
            remove_if_exists(&js)?;
         }
         Ok(())
      });
      if let Err(err) = moved {
         failed = true;
         log::error!("staged plugin {}: {err}", path.display());
      }
   }
   if failed {
      log::warn!("some plugins staged for {version} could not be moved, keeping them for retry");
      return;
   }
   match fs::remove_dir_all(&dir) {
      Ok(()) => log::info!("moved in the plugins staged for {version}"),
      Err(err) => log::error!("cleaning up staged plugins: {err}"),
   }
}

#[cfg(test)]
mod tests {
   use super::*;

   fn update(loader_crcs: &[(&str, u32)]) -> Update {
      Update {
         loader:      None,
         loader_crcs: loader_crcs
            .iter()
            .map(|&(name, crc)| (name.to_owned(), crc))
            .collect(),
         plugins:     Vec::new(),
         plugin_crcs: BTreeMap::new(),
         wasm:        BTreeSet::new(),
         site:        None,
      }
   }

   fn stage_dir() -> std::path::PathBuf {
      let stamp = std::time::SystemTime::now()
         .duration_since(std::time::UNIX_EPOCH)
         .unwrap()
         .as_nanos();
      let home = std::env::temp_dir().join(format!("sunbird-stage-{}-{stamp}", std::process::id()));
      fs::create_dir_all(home.join(STAGED)).unwrap();
      home
   }

   #[test]
   fn adoption_keeps_failed_files_and_retries_them() {
      let home = stage_dir();
      let stage = home.join(STAGED);
      let plugins = home.join("plugins");
      fs::create_dir_all(plugins.join("blocked.js")).unwrap();
      fs::write(stage.join(STAGED_FOR), VERSION).unwrap();
      atomic_file::replace(&stage.join("good.js"), b"good").unwrap();
      atomic_file::replace(&stage.join("blocked.js"), b"blocked").unwrap();
      fs::write(stage.join("partial.pending"), b"partial").unwrap();
      adopt_staged(&home, &plugins);
      assert_eq!(fs::read(plugins.join("good.js")).unwrap(), b"good");
      assert_eq!(fs::read(stage.join("blocked.js")).unwrap(), b"blocked");
      assert!(stage.join(STAGED_FOR).exists());
      assert!(!plugins.join("partial.pending").exists());
      fs::remove_dir(plugins.join("blocked.js")).unwrap();
      adopt_staged(&home, &plugins);
      assert_eq!(fs::read(plugins.join("blocked.js")).unwrap(), b"blocked");
      assert!(!stage.exists());
      fs::remove_dir_all(home).unwrap();
   }

   #[test]
   fn local_changes_discard_only_the_superseded_update() {
      let home = stage_dir();
      let stage = home.join(STAGED);
      let plugins = home.join("plugins");
      fs::create_dir_all(&plugins).unwrap();
      fs::write(plugins.join("edited.js"), b"local").unwrap();
      atomic_file::replace(&stage.join("edited.js"), b"older").unwrap();
      atomic_file::replace(&stage.join("other.js"), b"update").unwrap();
      atomic_file::replace(&stage.join(STAGED_FOR), VERSION.as_bytes()).unwrap();
      discard_staged(&home, "edited").unwrap();
      discard_staged(&home, "edited").unwrap();
      adopt_staged(&home, &plugins);
      assert_eq!(fs::read(plugins.join("edited.js")).unwrap(), b"local");
      assert_eq!(fs::read(plugins.join("other.js")).unwrap(), b"update");
      fs::remove_dir_all(home).unwrap();
   }

   #[test]
   fn adoption_waits_for_a_complete_compatible_stage() {
      let home = stage_dir();
      let stage = home.join(STAGED);
      let plugins = home.join("plugins");
      atomic_file::replace(&stage.join("good.js"), b"good").unwrap();
      adopt_staged(&home, &plugins);
      assert!(!plugins.exists());
      fs::write(stage.join(STAGED_FOR), "").unwrap();
      adopt_staged(&home, &plugins);
      assert!(!plugins.exists());
      fs::write(stage.join(STAGED_FOR), format!("{VERSION}z")).unwrap();
      adopt_staged(&home, &plugins);
      assert!(!plugins.exists());
      assert!(stage.join("good.js").exists());
      fs::remove_dir_all(home).unwrap();
   }

   #[test]
   fn verifies_scoped_catalog_and_requires_its_hashes() {
      let blob = serde_json::json!({
         "target": "android-arm64", "release": "0.1.7", "loader": "2026.12.05.1800-abc",
         "plugins": { "vyperia-example": 1 },
         "catalog": [{ "name": "vyperia-example", "description": "Example" }],
         "sha256": { "vyperia-example.js": crate::hex(&sha2::Sha256::digest(b"example")) },
         "min_runtime": { "vyperia-example": "2026.12.05.1800-abc" },
      });
      let body = serde_json::to_vec(&blob).unwrap();
      assert!(Site::parse(&body, Some("windows-x86_64")).is_err());
      let site = Site::parse(&body, Some("android-arm64")).unwrap();
      assert!(site.requires_newer("vyperia-example", "2026.12.05.1700-abc"));
      let hash = site.required_hash("vyperia-example.js").unwrap();
      assert!(verify_sha256("vyperia-example.js", hash, b"example").is_ok());
      assert!(verify_sha256("vyperia-example.js", hash, b"windows").is_err());
      let mut bad = blob;
      bad["release"] = "0.1.7/../0.1.6".into();
      assert!(Site::parse(&serde_json::to_vec(&bad).unwrap(), Some("android-arm64")).is_err());
      bad["release"] = "0.1.7".into();
      bad["sha256"] = serde_json::json!({});
      assert!(Site::parse(&serde_json::to_vec(&bad).unwrap(), Some("android-arm64")).is_err());
   }

   #[test]
   fn slow_catalog_job_is_exclusive_and_does_not_block_caller() {
      use std::sync::mpsc;
      let (entered_tx, entered_rx) = mpsc::channel();
      let (finish_tx, finish_rx) = mpsc::channel();
      assert!(start_catalog_job("test-install".to_owned(), move |name, slot| {
         catalog_phase("Verifying", slot, name);
         entered_tx.send(()).unwrap();
         finish_rx.recv_timeout(Duration::from_secs(5)).unwrap();
         "test finished".to_owned()
      }).unwrap());
      entered_rx.recv_timeout(Duration::from_secs(5)).unwrap();
      let active = catalog_activity().unwrap();
      assert_eq!(active.name, "test-install");
      assert_eq!(active.phase, "Verifying");
      assert!(!start_catalog_job("other".to_owned(), |_, _| panic!("overlapping install")).unwrap());
      assert!(busy());
      finish_tx.send(()).unwrap();
      let deadline = Instant::now() + Duration::from_secs(5);
      while busy() || catalog_activity().is_some() {
         assert!(Instant::now() < deadline);
         thread::sleep(Duration::from_millis(5));
      }
      assert_eq!(status().as_deref(), Some("test finished"));
   }

   #[test]
   fn manifest_cache_is_scoped_and_expires() {
      let now = Instant::now();
      let site = serde_json::from_value::<Site>(serde_json::json!({
         "loader": "1", "target": "windows-x86_64", "release": "0.1.7", "plugins": {}
      })).unwrap();
      let cache = ManifestCache { entry: Some((now, site)) };
      assert!(cache.get("windows-x86_64", now).is_some());
      assert!(cache.get("android-arm64", now).is_none());
      assert!(cache.get("windows-x86_64", now + CATALOG_TTL - Duration::from_secs(1)).is_some());
      assert!(cache.get("windows-x86_64", now + CATALOG_TTL).is_none());
      assert!(ManifestCache::default().get("windows-x86_64", now).is_none());
   }

   #[test]
   fn validates_the_downloaded_plugin_format() {
      assert!(decode_plugin(Format::Js, crate::WASM_MAGIC.to_vec()).is_err());
      assert!(decode_plugin(Format::Wasm, b"// javascript".to_vec()).is_err());
   }

   #[test]
   fn reads_launcher_crcs() {
      let site = serde_json::from_str::<Site>(
         r#"{"loader": "1", "launcher_crcs": {"sunbird-linux.sh": 42}, "plugins": {}}"#,
      )
      .unwrap();
      assert_eq!(site.launcher_crcs.get("sunbird-linux.sh"), Some(&42));
      let old = serde_json::from_str::<Site>(r#"{"loader": "1", "plugins": {}}"#).unwrap();
      assert!(old.launcher_crcs.is_empty() && old.loader_crcs.is_empty());
   }

   #[test]
   fn verifies_assets() {
      let script = b"#!/bin/sh\necho hi\n";
      let crc = crc32fast::hash(script);
      assert!(verify_asset("a.sh", b"#!/bin/sh", crc, script).is_ok());
      assert!(verify_asset("a.sh", b"#!/bin/sh", crc ^ 1, script).is_err());
      assert!(verify_asset("a.sh", b"MZ", crc, script).is_err());
   }

   #[test]
   fn verifies_loaders() {
      let dll = b"MZ...phoenix-version:2026.1-abc;...";
      let crc = crc32fast::hash(dll);
      let listed = update(&[("phoenix-windows-x86_64.dll", crc)]);
      assert!(verify_loader("phoenix-windows-x86_64.dll", "2026.1-abc", dll, &listed).is_ok());
      assert!(verify_loader("phoenix-windows-x86_64.dll", "2026.2-def", dll, &listed).is_err());
      assert!(verify_loader("libphoenix-linux-x86_64.so", "2026.1-abc", dll, &listed).is_err());
      let wrong = update(&[("phoenix-windows-x86_64.dll", crc ^ 1)]);
      assert!(verify_loader("phoenix-windows-x86_64.dll", "2026.1-abc", dll, &wrong).is_err());
   }
}
