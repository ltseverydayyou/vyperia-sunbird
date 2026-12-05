import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const ports = JSON.parse(read("ports.json"));
const testUser = "123456789012345678";
const channel = "234567890123456789";
const other = "345678901234567890";

function harness(name, configured = {}, nativePresence, extra = {}) {
  const settingHandlers = {};
  const hooks = new Map();
  const registrations = [];
  const updates = [];
  const calls = [];
  const cleanups = [];
  const gateway = Object.fromEntries([
    "ready", "readySupplemental", "presenceUpdate", "presencesReplace",
    "guildMembersChunk", "guildMemberListUpdate", "sessionsReplace",
    "guildCreate", "guildDelete", "voiceStateUpdate",
  ].map(event => [event, event]));

  function add(type, spec) {
    const record = { type, spec, active: true };
    registrations.push(record);
    return Object.assign(() => { record.active = false; }, {
      update(data) { updates.push([type, data]); },
      isLatest() { return true; },
    });
  }

  const ui = Object.fromEntries([
    "addMemberDecoration", "addMessageHeaderDecoration", "addMessageAccessory", "addMessageAction",
    "addComposerButton", "addHeaderButton", "addAccountButton", "addProfileTab", "addServerTooltip", "disableCallIdle", "hideCount",
  ].map(type => [type, spec => add(type, spec)]));
  Object.assign(ui, {
    async showSheet(options) { calls.push(["sheet", options]); return 0; },
    async choose(options) { calls.push(["choose", options]); return extra.choice ?? 0; },
    onEvent(event, fn, options) { return add("viewEvent", { event, fn, options }); },
    copy(value) { calls.push(["copy", value]); },
    openUrl(value) { calls.push(["url", value]); },
    toast(value) { calls.push(["toast", value]); },
  });

  const source = read(`dist/vyperia-${name}.js`);
  const permissions = source.match(/^\/\/ @permissions ([^\r\n]+)/m)?.[1].split(/\s+/) ?? [];
  const known = ["discord", "discord-read", "gateway", "http", "messages"];
  for (const perm of permissions) assert.ok(known.includes(perm), `Invalid permission ${perm}`);
  const api = {
    platform: extra.platform ?? "windows",
    ...(permissions.includes("gateway") ? {
      gateway,
      stores: {
        async sql(query, key) {
          const value = extra.cached?.(query, key);
          return value ? [{ payload: JSON.stringify(value) }] : [];
        },
      },
    } : {}),
    ...(permissions.includes("messages") ? { messages: { onSend: fn => add("send", fn) } } : {}),
    ...(permissions.includes("discord") || permissions.includes("discord-read") ? {
      discord: {
        onRequest: (filter, fn) => add("request", { filter, fn }),
        onResponse: (filter, fn) => add("response", { filter, fn }),
        async get(path) { calls.push(["get", path]); return extra.get?.(path) ?? { ok: false }; },
        async post(path, body) { calls.push(["post", path, body]); return extra.post?.(path, body) ?? { ok: false }; },
        async delete(path) { calls.push(["delete", path]); return extra.delete?.(path) ?? { ok: false }; },
        async me() { return extra.me ?? null; },
        ...(nativePresence && permissions.includes("discord") ? {
          async command(name, args) {
            assert.equal(name, "get_presence");
            return nativePresence(args.user_id);
          },
        } : {}),
        ...(extra.command && permissions.includes("discord") ? { command: extra.command } : {}),
      },
    } : {}),
    ...(permissions.includes("http") ? {
      async fetch(url) {
        calls.push(["fetch", url]);
        return { ok: true, text: () => "sample" };
      },
    } : {}),
    settings: {
      define(specs) {
        const values = {};
        for (const [key, spec] of Object.entries(specs)) {
          values[key] = configured[key] ?? spec.default;
          settingHandlers[key] = spec;
        }
        return values;
      },
    },
    commands: {
      register: spec => add("command", spec),
      list: () => registrations.filter(r => r.type === "command" && r.active).map(r => r.spec),
    },
    ui,
    sleep: ms => ms > 1000 ? new Promise(() => {}) : Promise.resolve(),
    on(handle, handler) {
      assert.equal(gateway[handle], handle);
      hooks.set(handle, handler);
    },
    onUnload(fn) { cleanups.push(fn); },
  };
  runInNewContext(source, { phoenix: api }, { filename: `vyperia-${name}.js`, timeout: 1000 });
  return {
    spec: type => registrations.find(entry => entry.type === type && entry.active)?.spec,
    emit: (name, data) => hooks.get(name)?.(data),
    unload: () => cleanups.forEach(fn => fn()),
    registrations, updates, calls, settingHandlers,
  };
}

for (const name of Object.keys(ports)) {
  test(`${name} registers and removes its Sunbird handlers`, () => {
    const host = harness(name);
    host.unload();
    assert.ok(host.registrations.every(record => !record.active));
    const source = read(`dist/vyperia-${name}.js`);
    assert.match(source, /^\/\/ @description Port to Discord Phoenix \(Rust\)\. Original by .+https:\/\//);
    assert.match(source, /^\/\/ @enabled false\r?$/m);
  });
}

test("platform icons survive incomplete presence updates and clear on offline", async () => {
  const host = harness("platform-indicators");
  const member = host.spec("addMemberDecoration");
  const header = host.spec("addMessageHeaderDecoration");
  assert.equal(member.render({ userId: testUser }), undefined);
  host.emit("readySupplemental", {
    merged_presences: { friends: [{ user_id: testUser, client_status: { mobile: "idle", desktop: "online" } }] },
  });
  assert.equal(header.render({ userId: testUser }).text, "Desktop · Mobile");
  assert.equal(member.render({ userId: testUser }).icons[1].color, 0xfff0b232);
  assert.match(member.render({ userId: testUser }).icons[1].svg, /viewBox="-400 -150 1800 1800"/);
  assert.deepEqual(host.updates, [
    ["addMemberDecoration", testUser], ["addMessageHeaderDecoration", testUser],
  ]);
  host.emit("presenceUpdate", { user: { id: testUser }, status: "online" });
  assert.equal(header.render({ userId: testUser }).icons.length, 2);
  const menu = host.spec("addMessageAction");
  const ctx = { message: { author: { id: testUser } }, currentUserId: other };
  assert.equal(menu.visible(ctx), true);
  await menu.onPress(ctx);
  assert.match(host.calls[0][1].text, /Mobile · Idle/);
  host.emit("presenceUpdate", { user: { id: testUser }, status: "offline" });
  assert.equal(menu.visible(ctx), false);
  assert.equal(member.render({ userId: testUser }), undefined);
});

test("session events use the best status per platform and reset on a new account", () => {
  const host = harness("platform-indicators");
  const member = host.spec("addMemberDecoration");
  host.emit("ready", { user: { id: testUser } });
  host.emit("sessionsReplace", [
    { status: "dnd", client_info: { client: "web" } },
    { status: "online", client_info: { client: "web" } },
  ]);
  assert.equal(member.render({ userId: testUser }).icons[0].color, 0xff23a55a);
  host.emit("ready", { user: { id: other } });
  assert.equal(member.render({ userId: testUser }), undefined);
});

test("platform icons can use Phoenix's local presence store", async () => {
  const host = harness("platform-indicators", {}, id =>
    id === testUser ? { status: "idle", platforms: [["desktop", "dnd"], ["web", "online"]], mobile_online: true } : null,
  );
  const member = host.spec("addMemberDecoration");
  assert.equal(member.render({ userId: testUser }), undefined);
  await new Promise(setImmediate);
  const badge = member.render({ userId: testUser });
  assert.equal(badge.text, "Desktop · Mobile · Web");
  assert.equal(badge.icons[0].color, 0xfff23f43);
  assert.equal(badge.icons[2].color, 0xff23a55a);
  assert.equal(member.render({ userId: other }), undefined);
  host.unload();
});

test("own session badges retain the desktop, mobile and console together", async () => {
  const host = harness("platform-indicators", {}, id =>
    id === testUser ? { status: "online", platforms: [["desktop", "online"]] } : null,
  );
  const view = host.spec("addMessageHeaderDecoration");
  const payload = {
    user: { id: testUser },
    sessions: [
      { session_id: "all", client_info: { client: "unknown" }, status: "online" },
      { session_id: "pc", client_info: { client: "desktop" }, status: "online" },
      { session_id: "console", client_info: { client: "embedded", os: "ps5" }, status: "idle" },
      { session_id: "phone", client_info: { client: "mobile" }, status: "dnd" },
    ],
  };
  host.emit("ready", payload);
  host.emit("ready", { user: { id: testUser } });
  assert.equal(view.render({ userId: testUser }).icons.length, 3);
  await new Promise(setImmediate);
  assert.equal(view.render({ userId: testUser }).text, "Desktop · Mobile · Embedded (Console or Game)");
  host.emit("sessionsReplace", [payload.sessions[1]]);
  assert.equal(view.render({ userId: testUser }).icons.length, 1);
  host.unload();
});

test("profiles and card badge responses retain original badges and avoid duplicate platforms", async () => {
  const host = harness("platform-indicators");
  const hooks = host.registrations.filter(entry => entry.type === "response").map(entry => entry.spec);
  assert.equal(hooks.map(hook => hook.filter.pathSuffix).join(","), "/profile,/badges");
  host.emit("presenceUpdate", { user_id: testUser, status: "online", client_status: { desktop: "online", xbox: "idle" } });
  const original = { user: { id: testUser }, badges: [{ id: "original" }], unrelated: "keep me" };
  const profile = { status: 200, path: `/users/${testUser}/profile?with_mutual_guilds=true`, json: () => original };
  const first = await hooks[0].fn(profile);
  assert.equal(first.body.badges.map(badge => badge.description ?? badge.id).join(","), "Desktop · Online (Platform Indicators),Embedded (Console or Game) · Idle (Platform Indicators),original");
  assert.match(first.body.badges[1].icon, /^phx_u_/);
  assert.match(first.body.badges[1].simple_icon_url, /\/plugins\/platform-art\/embedded-idle\.png$/);
  assert.equal(first.body.unrelated, original.unrelated);
  const second = await hooks[0].fn({ ...profile, json: () => first.body });
  assert.equal(second.body.badges.length, 3);
  const card = await hooks[1].fn({ status: 404, path: `/users/${testUser}/badges`, json: () => null });
  assert.equal(card.status, 200);
  assert.equal(typeof card.body.badges[0].badge_id, "number");
  assert.equal(card.body.badges[0].owned, true);
  assert.match(card.body.badges[1].simple_icon_url, /^https:\/\/cdn\.discordapp\.com\/badge-icons\/phx_u_/);
  assert.equal(await hooks[1].fn({ status: 403, path: `/users/${testUser}/badges` }), undefined);
  assert.equal(await hooks[0].fn({ ...profile, json: () => ({ user: { id: testUser, bot: true } }) }), undefined);
  host.unload();
});

test("native reads do not restore a device after gateway offline", async () => {
  const host = harness("platform-indicators", {}, () => ({ status: "online", platforms: [["desktop", "online"]] }));
  const member = host.spec("addMemberDecoration");
  member.render({ userId: testUser });
  host.emit("presenceUpdate", { user_id: testUser, status: "offline" });
  await new Promise(setImmediate);
  assert.equal(member.render({ userId: testUser }), undefined);
  host.emit("presenceUpdate", { user_id: testUser, status: "online", client_status: { mobile: "idle" } });
  assert.match(member.render({ userId: testUser }).text, /Mobile/);
  host.unload();
});

test("anonymous upload and final message share the same name and preserve spoiler and archive suffix", () => {
  const host = harness("anonymise-file-names", { method: "consistent", consistent: "testing" });
  const [upload, send] = host.registrations.filter(entry => entry.type === "request").map(entry => entry.spec.fn);
  const nick = "SPOILER_testing.tar.gz";
  const req = { path: "/channels/" + channel + "/attachments", json: () => ({ files: [{ id: "2", filename: "SPOILER_private.tar.gz" }] }) };
  assert.equal(upload(req).body.files[0].filename, nick);
  const body = { content: "file", attachments: [{ id: "2", filename: "SPOILER_private.tar.gz", uploaded_filename: "uploads/2/" + nick }] };
  assert.equal(send({ path: "/channels/" + channel + "/messages", json: () => body }).body.attachments[0].filename, nick);
  assert.equal(send({ path: "/channels/" + other + "/messages", json: () => body }), undefined);
  host.spec("addComposerButton").onPress({ channelId: channel });
  assert.equal(upload(req), undefined);
  host.unload();
});

test("profile themes keep the signed-in user's theme and other profile fields", async () => {
  const host = harness("no-profile-themes", {}, undefined, { me: { id: other } });
  const hook = host.spec("response").fn;
  const make = id => ({ status: 200, path: "/users/" + id + "/profile", json: () => ({
    user: { id }, user_profile: { bio: "test", theme_colors: [1, 2] }, guild_member_profile: { theme_colors: [3, 4], banner: "abc" },
  }) });
  const changed = await hook(make(testUser));
  assert.equal(changed.body.user_profile.bio, "test");
  assert.equal(changed.body.user_profile.theme_colors, undefined);
  assert.equal(changed.body.guild_member_profile.banner, "abc");
  assert.equal(await hook(make(other)), undefined);
  host.unload();
});

test("reply mentions respect cached user exceptions, forwards and the one-reply override", async () => {
  const role = "545454545454545454";
  const host = harness("no-reply-mention", { roleList: role }, undefined, {
    cached: query => query.includes("messages") ? { channel_id: channel, author: { id: testUser }, member: { roles: [role] } } : undefined,
  });
  const mute = harness("no-reply-mention");
  const make = (type = 0) => ({
    path: "/channels/" + channel + "/messages",
    json: () => ({ content: "reply", message_reference: { message_id: other, type }, allowed_mentions: { replied_user: true, parse: ["users"] } }),
  });
  assert.equal(await host.spec("request").fn(make()), undefined);
  assert.equal(await mute.spec("request").fn(make(1)), undefined);
  const change = await mute.spec("request").fn(make());
  assert.equal(change.body.allowed_mentions.replied_user, false);
  assert.equal(change.body.allowed_mentions.parse[0], "users");
  mute.spec("addComposerButton").onPress({ channelId: channel });
  assert.equal(await mute.spec("request").fn(make()), undefined);
  assert.equal((await mute.spec("request").fn(make())).body.allowed_mentions.replied_user, false);
  host.unload();
  mute.unload();
});

test("timeout duration uses the cached guild member's current deadline", async () => {
  const host = harness("show-timeout-duration", {}, undefined, {
    cached: () => ({ communication_disabled_until: new Date(Date.now() + 120_000).toISOString() }),
  });
  const ctx = { message: { guild_id: channel, author: { id: other } } };
  assert.equal(await host.spec("addMessageAction").visible(ctx), true);
  assert.match((await host.spec("addMessageAccessory").render(ctx)).text, /^Timeout until /);
  await host.spec("addMessageAction").onPress(ctx);
  assert.match(host.calls[0][1].text, /2m remaining/);
  host.unload();
});

test("view icons preserves animated artwork and uses trusted CDN paths", async () => {
  const avatar = "a_0123456789abcdef0123456789abcdef";
  const host = harness("view-icons", { format: "jpg", resolution: "512" }, undefined, {
    get: path => ({ ok: path.endsWith("/profile"), json: () => ({ user: { id: testUser, avatar } }) }),
  });
  await host.spec("addMessageAction").onPress({ message: { author: { id: testUser } } });
  const [, url] = host.calls.find(([kind]) => kind === "url");
  assert.equal(url, "https://cdn.discordapp.com/avatars/" + testUser + "/" + avatar + ".webp?size=512&animated=true");
  host.unload();
});

test("quick mention copies a mention without sending a message", () => {
  const host = harness("quick-mention");
  const menu = host.spec("addMessageAction");
  menu.onPress({ message: { author: { id: testUser } } });
  assert.deepEqual(host.calls[0], ["copy", "<@" + testUser + "> "]);
  host.unload();
});

test("quick mention appends to the native draft without sending", async () => {
  const calls = [];
  const host = harness("quick-mention", {}, undefined, {
    async command(name, args) {
      calls.push([name, args]);
      if (name === "get_draft") return "Existing draft";
    },
  });
  await host.spec("addMessageAction").onPress({ channelId: channel, message: { author: { id: testUser } } });
  assert.equal(calls[1][0], "set_draft");
  assert.equal(calls[1][1].draft, "Existing draft <@" + testUser + "> ");
  assert.equal(host.calls.length, 0);
  host.unload();
});

test("sticker links distinguish GIF, Lottie and image formats", async () => {
  const host = harness("copy-sticker-links");
  const menu = host.spec("addMessageAction");
  await menu.onPress({ message: { sticker_items: [{ id: other, format_type: 4, name: "GIF sticker" }] } });
  assert.equal(host.calls.find(([kind]) => kind === "copy")[1],
    "https://media.discordapp.net/stickers/" + other + ".gif?size=512&lossless=true");
  host.unload();
});

test("unindent preserves inline code and relative indentation in a fence", async () => {
  const host = harness("unindent");
  const fence = String.fromCharCode(96).repeat(3);
  const body = "Here\n" + fence + "js\n    a()\n      b()\n" + fence;
  assert.equal(host.spec("send")(body), "Here\n" + fence + "js\na()\n  b()\n" + fence);
  assert.equal(host.spec("send")("Inline " + fence + "  a()  " + fence), undefined);
  assert.equal(host.spec("request").fn({
    path: "/channels/" + channel + "/messages/" + other,
    json: () => ({ content: body, flags: 4 }),
  }).body.flags, 4);
  host.unload();
});

test("connections use only public records and link to a fixed provider", async () => {
  const host = harness("show-connections", {}, undefined, {
    get: path => ({ ok: path.endsWith("/profile"), json: () => ({ connected_accounts: [
      { type: "github", name: "example" }, { type: "custom", name: "name", id: "https://example.test/" },
    ] }) }),
  });
  const [github, custom] = await host.spec("addProfileTab").render({ userId: testUser });
  assert.equal(github.label, "GitHub · example");
  github.onPress();
  assert.equal(host.calls.at(-1)[1], "https://github.com/example");
  assert.equal(custom.type, "text");
  host.unload();
});

test("voice decorations are removed when the client reports a disconnect", () => {
  const host = harness("user-voice-show");
  const member = host.spec("addMemberDecoration");
  host.emit("voiceStateUpdate", { user_id: testUser, channel_id: channel, guild_id: other });
  assert.equal(member.render({ userId: testUser }).text, "In voice");
  host.emit("voiceStateUpdate", { user_id: testUser, channel_id: null, guild_id: other });
  assert.equal(member.render({ userId: testUser }), undefined);
  host.unload();
});

test("valid reply loads only the referenced message in the relevant channel", async () => {
  const host = harness("valid-reply", {}, undefined, {
    get: path => ({ ok: path.endsWith("/messages/" + other), json: () => ({
      id: other, author: { username: "test" }, content: "Visible original",
    }) }),
  });
  const row = host.spec("addMessageAccessory");
  assert.equal(await row.render({ channelId: channel, message: { type: 19, message_reference: { message_id: other } } }),
    "Reply to test · Visible original");
  assert.equal(host.calls.length, 1);
  host.unload();
});

test("friend invites use the local viewer and honor a declined revoke", async () => {
  const host = harness("friend-invites", {}, undefined, {
    choice: 1,
    post: () => ({ ok: true, json: () => ({ code: "Example", max_uses: 5 }) }),
    get: () => ({ ok: true, json: () => [] }),
  });
  const command = host.spec("command");
  await command.execute("create");
  assert.equal(host.calls[0][1], "/users/@me/invites");
  assert.deepEqual(host.calls.find(([kind]) => kind === "copy"), ["copy", "https://discord.gg/Example"]);
  await command.execute("list");
  assert.match(host.calls.at(-1)[1].text, /No active friend invites/);
  await command.execute("revoke");
  assert.equal(host.calls.some(([kind]) => kind === "delete"), false);
  host.unload();
});

test("clear URLs preserves signed links, query order and inline code", () => {
  const host = harness("clear-urls");
  const send = host.spec("send");
  assert.equal(send("See <https://x.test/a?b=1&utm_source=test&b=2#part>"), "See <https://x.test/a?b=1&b=2#part>");
  assert.equal(send("https://x.test/a?signature=keep&utm_medium=test"), undefined);
  assert.equal(send("`https://x.test/a?utm_source=keep`"), undefined);
  const edit = host.spec("request").fn;
  assert.equal(edit({ path: "/users/@me", json: () => null }), undefined);
  assert.equal(edit({
    path: `/channels/${channel}/messages/${other}`,
    json: () => ({ content: "https://x.test/?utm_source=test", flags: 4 }),
  }).body.flags, 4);
});

test("silent sending preserves flags and only applies once to the armed channel", () => {
  const host = harness("silent-message-toggle");
  const button = host.spec("addComposerButton");
  const request = host.spec("request").fn;
  const req = { path: `/channels/${channel}/messages`, json: () => ({ content: "test", flags: 4 }) };
  button.onPress({ channelId: channel });
  assert.equal(request(req).body.flags, 4100);
  assert.equal(request(req), undefined);
  button.onPress({ channelId: channel });
  assert.equal(request({ ...req, path: `/channels/${other}/messages` }), undefined);
  assert.equal(request(req), undefined);
});

test("silent typing respects channel exceptions", () => {
  const host = harness("silent-typing", { showTypingIn: channel });
  const request = host.spec("request").fn;
  assert.equal(request({ path: `/channels/${channel}/typing` }), undefined);
  assert.equal(request({ path: `/channels/${other}/typing` }), false);
  assert.equal(request({ path: `/channels/${other}/messages` }), undefined);
});

test("text file copying only fetches small Discord CDN attachments", async () => {
  const host = harness("copy-file-contents");
  const action = host.spec("addMessageAction");
  const file = { filename: "file.txt", size: 15, url: `https://cdn.discordapp.com/attachments/${channel}/${other}/file.txt` };
  assert.equal(action.visible({ message: { attachments: [{ ...file, url: "https://example.com/file.txt" }] } }), false);
  assert.equal(action.visible({ message: { attachments: [{ ...file, size: 300000 }] } }), false);
  const ctx = { message: { attachments: [file] } };
  assert.equal(action.visible(ctx), true);
  await action.onPress(ctx);
  assert.deepEqual(host.calls.slice(0, 2), [["fetch", file.url], ["copy", "sample"]]);
});

test("local custom commands expand named arguments without returning public text", () => {
  const host = harness("custom-commands", {
    commands: '[{"name":"greet","message":"Hello {{name=there}}","local":true}]',
  });
  const command = host.spec("command");
  const replies = [];
  assert.equal(command.execute('name="test user"', { reply: line => replies.push(line) }), undefined);
  assert.deepEqual(replies, ["Hello test user"]);
});

test("quick delete handles only authorized messages and rejects cross-account requests", async () => {
  const mid = "456789012345678901";
  const guild = "567890123456789012";
  const role = "678901234567890123";
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const fixture = (author, server = undefined) => ({
    messageId: mid, channelId: channel, currentUserId: testUser,
    message: { id: mid, channel_id: channel, author: { id: author }, guild_id: server },
  });
  const click = h => h.spec("viewEvent").fn;
  let host = harness("quick-delete", {}, undefined, {
    me: { id: testUser }, delete: () => ({ ok: true }),
  });
  assert.equal(click(host)(fixture(testUser)), true);
  assert.equal(click(host)(fixture(testUser)), true);
  await flush();
  assert.equal(host.calls.filter(c => c[0] === "delete").length, 1);
  assert.equal(click(host)(fixture(other)), false);
  assert.equal(click(host)({ ...fixture(testUser), message: null }), false);
  host.unload();
  assert.equal(host.registrations.some(r => r.active), false);

  const cache = (deny) => (query, key) => {
    if (query.includes("FROM guilds")) return { owner_id: other, roles: [
      { id: guild, permissions: "1024" },
      { id: role, permissions: "8192" },
    ] };
    if (query.includes("FROM members")) return { roles: [role] };
    if (query.includes("FROM channels")) return { type: 0 };
    if (query.includes("FROM channel_overwrites")) return deny
      ? [{ id: testUser, type: 1, allow: "0", deny: "8192" }] : [];
  };
  host = harness("quick-delete", {}, undefined, { me: { id: testUser }, cached: cache(false), delete: () => ({ ok: true }) });
  assert.equal(click(host)(fixture(other, guild)), true);
  await flush();
  assert.equal(host.calls.filter(c => c[0] === "delete").length, 1);

  host = harness("quick-delete", {}, undefined, { me: { id: testUser }, cached: cache(true), delete: () => ({ ok: true }) });
  assert.equal(click(host)(fixture(other, guild)), true);
  await flush();
  assert.equal(host.calls.filter(c => c[0] === "delete").length, 0);

  host = harness("quick-delete", {}, undefined, { me: { id: other }, delete: () => ({ ok: true }) });
  assert.equal(click(host)(fixture(testUser)), true);
  await flush();
  assert.equal(host.calls.filter(c => c[0] === "delete").length, 0);
});

test("mobile Quick Delete uses the native message menu", async () => {
  const host = harness("quick-delete", {}, undefined, {
    platform: "android", me: { id: testUser }, delete: () => ({ ok: true }),
  });
  const action = host.spec("addMessageAction");
  assert.equal(action.label, "Quick Delete");
  const message = { id: "456789012345678901", channel_id: channel, author: { id: testUser } };
  const ctx = { message, currentUserId: testUser, channelId: channel };
  assert.equal(action.visible(ctx), true);
  assert.equal(action.visible({ ...ctx, message: { ...message, author: { id: other } } }), false);
  action.onPress(ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(host.calls.filter(c => c[0] === "delete").length, 1);
  host.unload();
});
