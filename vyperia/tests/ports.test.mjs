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

function harness(name, configured = {}, nativePresence) {
  const settingHandlers = {};
  const hooks = new Map();
  const registrations = [];
  const updates = [];
  const calls = [];
  const cleanups = [];
  const gateway = Object.fromEntries([
    "ready", "readySupplemental", "presenceUpdate", "presencesReplace",
    "guildMembersChunk", "guildMemberListUpdate", "sessionsReplace",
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
    "addComposerButton", "addHeaderButton", "addServerTooltip", "disableCallIdle", "hideCount",
  ].map(type => [type, spec => add(type, spec)]));
  Object.assign(ui, {
    async showSheet(options) { calls.push(["sheet", options]); return 0; },
    async choose(options) { calls.push(["choose", options]); return 0; },
    copy(value) { calls.push(["copy", value]); },
    openUrl(value) { calls.push(["url", value]); },
    toast(value) { calls.push(["toast", value]); },
  });

  const source = read(`dist/vyperia-${name}.js`);
  const permissions = source.match(/^\/\/ @permissions ([^\r\n]+)/m)?.[1].split(/\s+/) ?? [];
  const known = ["discord", "discord-read", "gateway", "http", "messages"];
  for (const perm of permissions) assert.ok(known.includes(perm), `Invalid permission ${perm}`);
  const api = {
    platform: "windows",
    ...(permissions.includes("gateway") ? { gateway } : {}),
    ...(permissions.includes("messages") ? { messages: { onSend: fn => add("send", fn) } } : {}),
    ...(permissions.includes("discord") || permissions.includes("discord-read") ? {
      discord: {
        onRequest: (filter, fn) => add("request", { filter, fn }),
        onResponse: (filter, fn) => add("response", { filter, fn }),
        async get(path) { calls.push(["get", path]); return { ok: false }; },
        ...(nativePresence && permissions.includes("discord") ? {
          async me() { return null; },
          async command(name, args) {
            assert.equal(name, "get_presence");
            return nativePresence(args.user_id);
          },
        } : {}),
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

test("profile badges preserve existing badges and display simultaneous device statuses", async () => {
  const host = harness("platform-indicators", {}, id =>
    id === testUser ? { status: "online", platforms: [["desktop", "online"], ["embedded", "idle"]] } : null,
  );
  const response = host.spec("response").fn;
  const existing = { id: "official", description: "Existing badge", icon: "abc" };
  const ctx = { status: 200, path: `/users/${testUser}/profile?with_mutual_guilds=true`,
    json: () => ({ user: { id: testUser }, badges: [existing], extra: "preserved" }) };
  const result = await response(ctx);
  assert.equal(result.body.badges.length, 3);
  assert.match(result.body.badges[0].simple_icon_url, /desktop-online\.png$/);
  assert.match(result.body.badges[1].simple_icon_url, /embedded-idle\.png$/);
  assert.equal(result.body.badges[2], existing);
  assert.equal(result.body.extra, "preserved");
  assert.match(result.body.badges[0].icon, /^phx_u_[a-f0-9]+$/);
  assert.equal(await response({ ...ctx, status: 403 }), undefined);
  assert.equal(await response({ ...ctx, path: `/users/${other}/profile` }), undefined);
  host.emit("presenceUpdate", { user: { id: testUser }, status: "offline" });
  assert.equal(await response(ctx), undefined);
  host.unload();
  assert.ok(host.registrations.every(record => !record.active));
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
