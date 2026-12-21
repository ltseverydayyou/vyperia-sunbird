// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560), Nuckyz (https://discord.com/users/235834946571337729).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord-read

const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm-1 6h2v7h-2zm0-3h2v2h-2z" fill-rule="evenodd"/></svg>';
const id = /^\d{17,20}$/;
              
               
                       
                    
                                    
                                      
                                      
                      
  
let busy = false;
let stopped = false;

const button = phoenix.ui.addHeaderButton({
  icon,
  label: "Server info",
  async onPress({ channelId }) {
    if (busy) return;
    if (!channelId || !id.test(channelId)) {
      phoenix.ui.toast("Open a server channel to view its information.");
      return;
    }
    busy = true;
    try {
      const response = await phoenix.discord.get(`/channels/${channelId}`);
      if (stopped) return;
      if (!response.ok) throw new Error();
      const guildId = response.json                       ()?.guild_id;
      if (!guildId || !id.test(guildId)) {
        phoenix.ui.toast("This channel is a direct message.");
        return;
      }
      const data = await phoenix.discord.get(`/guilds/${guildId}?with_counts=true`);
      if (stopped) return;
      if (!data.ok) throw new Error();
      const guild = data.json       ();
      const epoch = 1420070400000 + Number(BigInt(guildId) >> 22n);
      const rows = [
        guild.description,
        `Server ID · ${guildId}`,
        `Created · ${new Date(epoch).toLocaleDateString()}`,
        guild.owner_id && `Owner ID · ${guild.owner_id}`,
        guild.approximate_member_count !== undefined && `Members · ${guild.approximate_member_count.toLocaleString()}`,
        guild.approximate_presence_count !== undefined && `Online · ${guild.approximate_presence_count.toLocaleString()}`,
        guild.premium_subscription_count !== undefined && `Boosts · ${guild.premium_subscription_count}`,
        guild.features?.length && `Features · ${guild.features.join(", ")}`,
      ].filter(Boolean);
      const index = await phoenix.ui.showSheet({ title: guild.name, text: rows.join("\n"), options: ["Copy server ID"] });
      if (!stopped && index === 0) phoenix.ui.copy(guildId);
    } catch {
      if (!stopped) phoenix.ui.toast("Could not load server info.");
    } finally {
      busy = false;
    }
  },
});
phoenix.onUnload(() => {
  stopped = true;
  button();
});
