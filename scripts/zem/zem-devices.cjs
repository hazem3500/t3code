#!/usr/bin/env node
// Manage the devices that may use the Oz Lab chat bridge without a T3 cookie (the desktop app).
// Run on the Oz Lab host:
//   node zem-devices.cjs code [--tell-bot]   a one-time code, valid 10 minutes
//   node zem-devices.cjs list                paired devices (id, name, last used)
//   node zem-devices.cjs revoke <id|all>     cut a device off at once
// --tell-bot asks the Chief of Staff, in its own chat, to repeat the code, since the bot API can
// only send to a bot, not post as one. The code then passes through the bot's model provider;
// it works once and expires in 10 minutes.
"use strict";
const bridge = require("./omb-bridge.cjs");
const devices = require("./omb-devices.cjs");

async function main(argv, env = process.env) {
  const [command, arg] = argv;
  const file = devices.devicesFile(env);
  if (command === "code") {
    const { code } = devices.mintCode(file);
    if (argv.includes("--tell-bot")) {
      await bridge.postToCos(
        bridge.config(env),
        `Oz Lab (T3 Code) is pairing a device. Reply with only this code, nothing else: ${code}`,
      );
      console.log("Asked the Chief of Staff to show the code in its chat. It works once, for 10 minutes.");
    } else {
      console.log(`${code}\nWorks once, for 10 minutes.`);
    }
    return 0;
  }
  if (command === "list") {
    const rows = devices.list(file);
    if (rows.length === 0) console.log("No paired devices.");
    for (const d of rows) {
      console.log(
        `${d.id}  ${d.label}  paired ${new Date(d.created).toISOString().slice(0, 10)}  last used ${new Date(d.lastUsed).toISOString().slice(0, 10)}`,
      );
    }
    return 0;
  }
  if (command === "revoke" && arg) {
    const n = devices.revoke(file, arg);
    console.log(n > 0 ? `Revoked ${n}.` : "No such device.");
    return n > 0 ? 0 : 1;
  }
  console.error("Usage: zem-devices.cjs code [--tell-bot] | list | revoke <id|all>");
  return 2;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(error.message || "Failed.");
      process.exit(1);
    },
  );
}

module.exports = { main };
