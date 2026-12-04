type Invite = { code?: string; expires_at?: string; uses?: number; max_uses?: number };
const path = "/users/@me/invites";

function format(invite: Invite) {
  const code = invite?.code;
  if (!code || !/^[a-z0-9-]{2,64}$/i.test(code)) return;
  const parts = ["https://discord.gg/" + code];
  const date = Date.parse(invite.expires_at ?? "");
  if (Number.isFinite(date)) parts.push("Expires " + new Date(date).toLocaleString());
  if (typeof invite.max_uses === "number") parts.push("Uses " + (invite.uses ?? 0) + "/" + invite.max_uses);
  return parts;
}

const remove = phoenix.commands.register({
  name: "friend-invite",
  description: "Manage friend invites with create, list or revoke",
  async execute(args) {
    try {
      switch (args.trim().toLowerCase()) {
        case "create": {
          const res = await phoenix.discord.post(path, {});
          if (!res.ok) break;
          const parts = format(res.json<Invite>());
          if (!parts) break;
          const choice = await phoenix.ui.showSheet({ title: "Friend invite", text: parts.join("\n"), options: ["Copy link"] });
          if (choice === 0) phoenix.ui.copy(parts[0]);
          return;
        }
        case "list": {
          const res = await phoenix.discord.get(path);
          if (!res.ok) break;
          const list = res.json<Invite[]>();
          if (!Array.isArray(list)) break;
          const lines = list.flatMap(invite => format(invite)?.join(" · ") ?? []);
          await phoenix.ui.showSheet({ title: "Friend invites", text: lines.join("\n") || "No active friend invites." });
          return;
        }
        case "revoke": {
          const choice = await phoenix.ui.choose({
            title: "Revoke all friend invites?",
            message: "Every existing friend invite link will expire.",
            options: [{ label: "Revoke all", danger: true }, "Cancel"],
          });
          if (choice !== 0) return;
          const res = await phoenix.discord.delete(path);
          if (!res.ok) break;
          phoenix.ui.toast("Friend invites revoked");
          return;
        }
        default:
          phoenix.ui.toast("Use /friend-invite with create, list or revoke");
          return;
      }
    } catch {}
    phoenix.ui.toast("Discord did not complete the friend invite request");
  },
});
phoenix.onUnload(remove);
