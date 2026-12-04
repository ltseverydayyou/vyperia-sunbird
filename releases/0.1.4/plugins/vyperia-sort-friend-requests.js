// @description Port to Discord Phoenix (Rust). Original by Megumin (https://discord.com/users/545581357812678656).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord-read

                                                                                                      
const opts = phoenix.settings.define({
  showDates: { type: "switch", title: "Show request dates", default: true },
});

const entry = phoenix.ui.addAccountButton({
  label: "Friend requests by date",
  icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M7 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM1 22v-3a6 6 0 0 1 12 0v3H1zm14-11h8v2h-8zm0 4h6v2h-6zm0 4h4v2h-4z"/></svg>',
  async onPress() {
    try {
      const response = await phoenix.discord.get("/users/@me/relationships");
      if (!response.ok) throw new Error("Friend requests could not be fetched");
      const data = response.json            ();
      const rows = Array.isArray(data) ? data.filter(row => row?.type === 3 || row?.type === 4) : [];
      const since = (row          ) => Date.parse(row.since ?? "") || 0;
      rows.sort((a, b) => since(b) - since(a));
      const text = rows.map(row => {
        const name = row.user?.global_name || row.user?.username || "Unknown user";
        const date = opts.showDates && since(row) ? " · " + new Date(since(row)).toLocaleDateString() : "";
        return name + " · " + (row.type === 3 ? "Incoming" : "Outgoing") + date;
      }).join("\n");
      await phoenix.ui.showSheet({
        title: "Friend requests by date", text: text || "No pending friend requests.", options: ["Close"],
      });
    } catch {
      phoenix.ui.toast("Could not load friend requests");
    }
  },
});
phoenix.onUnload(entry);
