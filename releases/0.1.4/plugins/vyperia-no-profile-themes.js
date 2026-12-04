// @description Port to Discord Phoenix (Rust). Original by TheKodeToad (https://discord.com/users/706152404072267788).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord

                                                                  
                
                         
                       
                               
  

function strip(theme        ) {
  if (!theme || !Object.hasOwn(theme, "theme_colors")) return theme;
  const { theme_colors, ...other } = theme;
  return other;
}

const remove = phoenix.discord.onResponse({
  method: "GET", pathPrefix: "/users/", pathSuffix: "/profile",
}, async res => {
  if (res.status < 200 || res.status >= 300) return;
  const id = /^\/users\/(\d{17,20})\/profile(?:\?|$)/.exec(res.path)?.[1];
  if (!id) return;
  const profile = res.json         ();
  if (!profile || typeof profile !== "object" || profile.user?.id !== id) return;
  const user = strip(profile.user_profile);
  const guild = strip(profile.guild_member_profile);
  if (user === profile.user_profile && guild === profile.guild_member_profile) return;
  const own = await phoenix.discord.me().catch(() => null);
  if (!own?.id || own.id === id) return;
  return { body: { ...profile, user_profile: user, guild_member_profile: guild } };
});
phoenix.onUnload(remove);
