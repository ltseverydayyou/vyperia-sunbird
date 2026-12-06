use std::{fs, io::{self, BufReader, Read, Write}, path::Path, time::Duration};
use misstep::{OptionExt, ResultExt};
use sha2::{Digest, Sha256};
use crate::{boot::Boot, discord, http};

const KEY: &str = if cfg!(target_arch="aarch64") { "windows-aarch64" } else { "windows-x86_64" };

#[derive(Clone, Debug)]
pub struct Distro {
   pub version: String,
   pub url: String,
   pub sha: String,
   pub size: usize,
}

pub fn fetch(site: &str) -> misstep::Result<Distro> {
   let data = http::text(&format!("{site}/discord.json"), Duration::from_secs(8))?;
   let json: serde_json::Value = serde_json::from_str(&data).context("Invalid Phoenix build feed")?;
   let row = &json["distros"][KEY];
   let field = |key| row[key].as_str().map(str::to_owned).context("Missing Phoenix distribution field");
   let version = field("version")?;
   let url = field("url")?;
   let sha = field("sha256")?;
   let size = row["size"].as_u64().and_then(|n| usize::try_from(n).ok()).context("Missing Phoenix package size")?;
   if discord::parts(&version).is_none_or(|v| v.len()!=4)
      || !url.starts_with("https://")
      || sha.len()!=64 || !sha.bytes().all(|b| b.is_ascii_hexdigit())
      || size == 0 || size > 1<<30 {
      misstep::bail!("Invalid Phoenix distribution metadata");
   }
   Ok(Distro {version,url,sha,size})
}

pub fn newer(current: Option<&str>, available: Option<&str>) -> bool {
   let Some(available) = available.and_then(discord::parts).filter(|v| v.len()==4) else { return false; };
   current.and_then(discord::parts).is_none_or(|have| have < available)
}

pub fn stage(home: &Path, distro: &Distro, boot: &Boot) -> misstep::Result<()> {
   let dir=home.join("discord");
   fs::create_dir_all(&dir)?;
   let final_dir=dir.join(&distro.version);
   if final_dir.is_dir() {
      if discord::version(&final_dir).as_deref()==Some(&distro.version) {
         return Ok(());
      }
      misstep::bail!("The existing staged Phoenix package is incomplete. Remove or repair it before updating.");
   }
   let suffix=format!("{}-{}",distro.version,std::process::id());
   let package=dir.join(format!("{suffix}.distro"));
   let partial=dir.join(format!("{suffix}.partial"));
   let result=(|| -> misstep::Result<()> {
      fs::create_dir(&partial)?;
      boot.phase("Downloading Phoenix...",Some(0));
      let mut last=0;
      http::download_package(&distro.url,&package,distro.size,|done|{
         let percent=((done as u64)*100/(distro.size as u64)) as u32;
         if percent!=last {
            boot.phase(format!("Downloading Phoenix... {percent}%"),Some(percent));
            last=percent;
         }
      })?;
      boot.phase("Verifying Phoenix package...",None);
      verify_package(&package, distro)?;
      boot.phase("Extracting Phoenix...",None);
      unpack(&package,&partial)?;
      if discord::version(&partial).as_deref()!=Some(&distro.version) {
         misstep::bail!("The extracted executable reports an unexpected Phoenix version");
      }
      fs::rename(&partial,&final_dir)?;
      Ok(())
   })();
   let _=fs::remove_file(package);
   if result.is_err() {let _=fs::remove_dir_all(partial);}
   result
}

fn verify_package(path: &Path, distro: &Distro) -> misstep::Result<()> {
   let mut file=fs::File::open(path)?;
   if file.metadata()?.len()!=distro.size as u64 {misstep::bail!("Phoenix package size mismatch");}
   let mut hash=Sha256::new();
   let mut buf=vec![0u8;1<<20];
   loop {let len=file.read(&mut buf)?; if len==0 {break;} hash.update(&buf[..len]);}
   let hex:String=hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
   if !hex.eq_ignore_ascii_case(&distro.sha) {misstep::bail!("Phoenix download SHA-256 mismatch");}
   Ok(())
}

fn safe_path(path: &Path) -> bool {
   !path.as_os_str().is_empty() && path.components().all(|part| match part {
      std::path::Component::Normal(p) => {
         let s=p.to_string_lossy();
         !s.contains([':', '\\', '/']) && !s.ends_with(['.',' '])
            && !s.is_empty()
            && !matches!(s.split('.').next().unwrap_or("").to_ascii_uppercase().as_str(),
               "CON"|"PRN"|"AUX"|"NUL"|"COM1"|"COM2"|"COM3"|"COM4"|"COM5"|"COM6"|"COM7"|"COM8"|"COM9"|
               "LPT1"|"LPT2"|"LPT3"|"LPT4"|"LPT5"|"LPT6"|"LPT7"|"LPT8"|"LPT9")
      },
      _=>false,
   })
}

fn unpack(package:&Path,to:&Path) -> misstep::Result<()> {
   let reader=brotli_decompressor::Decompressor::new(BufReader::new(fs::File::open(package)?),1<<16);
   let mut archive=tar::Archive::new(reader);
   let mut total=0u64; let mut count=0u32;
   for entry in archive.entries()? {
      let mut entry=entry?;
      if !entry.header().entry_type().is_file() {continue;}
      let path=entry.path()?.into_owned();
      let Ok(rel)=path.strip_prefix("files") else {continue;};
      if !safe_path(rel) {misstep::bail!("Unsafe Phoenix archive path");}
      total=total.saturating_add(entry.size()); count+=1;
      if total>2<<30 || count>50_000 {misstep::bail!("Phoenix archive exceeds extraction limit");}
      let dest=to.join(rel);
      if let Some(parent)=dest.parent() {fs::create_dir_all(parent)?;}
      let mut out=fs::OpenOptions::new().write(true).create_new(true).open(dest)?;
      io::copy(&mut entry,&mut out)?;out.flush()?;
   }
   Ok(())
}

#[cfg(test)]
mod tests {
   use super::*;
   #[test] fn only_offers_an_upgrade() {
      assert!(newer(None, Some("0.1.0.2498")));
      assert!(newer(Some("0.1.0.2383"), Some("0.1.0.2498")));
      assert!(!newer(Some("0.1.0.2498"), Some("0.1.0.2498")));
      assert!(!newer(Some("0.1.0.3000"), Some("0.1.0.2498")));
      assert!(!newer(Some("0.1.0.2383"), None));
      assert!(!newer(None, Some("../bad")));
   }
   #[test]
   #[ignore = "requires an independently downloaded Phoenix 2498 distro and 2383 executable"]
   fn official_distribution_upgrade_preserves_data() {
      let package=std::env::var_os("VYPERIA_TEST_DISTRO").expect("VYPERIA_TEST_DISTRO");
      let old=std::env::var_os("VYPERIA_TEST_OLD_EXE").expect("VYPERIA_TEST_OLD_EXE");
      let root=std::env::temp_dir().join(format!("vyperia-setup-verify-{}",std::process::id()));
      struct Cleanup(std::path::PathBuf);
      impl Drop for Cleanup { fn drop(&mut self) {let _=fs::remove_dir_all(&self.0);} }
      fs::create_dir(&root).unwrap();
      let _cleanup=Cleanup(root.clone());
      let home=root.join("Sunbird");
      let app=root.join("DiscordPhoenix/app");
      let staged=home.join("discord/0.1.0.2498");
      fs::create_dir_all(&app).unwrap();
      fs::create_dir_all(&staged).unwrap();
      fs::copy(old,app.join("Discord.exe")).unwrap();
      let sentinel=root.join("DiscordPhoenix/settings-test");
      fs::write(&sentinel,b"preserve account data").unwrap();
      assert_eq!(discord::version(&app).as_deref(),Some("0.1.0.2383"));
      let distro=Distro {
         version:"0.1.0.2498".into(),url:"https://development.dl2.discordapp.net/".into(),
         sha:"b059a27c8e245642946211e5d485df316e1b1e0dbb448ed145083e64baaab67a".into(),
         size:230508740,
      };
      verify_package(Path::new(&package),&distro).unwrap();
      unpack(Path::new(&package),&staged).unwrap();
      assert_eq!(discord::version(&staged).as_deref(),Some("0.1.0.2498"));
      // A downloaded update is never applied merely by checking versions.
      assert_eq!(discord::staged_version(&home).as_deref(),Some("0.1.0.2498"));
      assert_eq!(discord::version(&app).as_deref(),Some("0.1.0.2383"));
      discord::apply(&home,&app,&distro.version).unwrap();
      assert_eq!(discord::version(&app).as_deref(),Some("0.1.0.2498"));
      assert_eq!(fs::read(&sentinel).unwrap(),b"preserve account data");
      assert!(!staged.exists());
   }

   #[test] fn rejects_unsafe_package_paths() {
      assert!(safe_path(Path::new("modules/client.dll")));
      for path in ["../outside","C:/evil","foo:bar","NUL","abc/COM1.txt","abc."] {
         assert!(!safe_path(Path::new(path)),"{path}");
      }
   }
}
