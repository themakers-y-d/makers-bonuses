// card-import/bank.mjs — kept so earlier installs, notes and the setup scripts' hints keep working:
// Bank Hapoalim, through connect.mjs (which reads every bank and card company in providers.mjs).
//   node bank.mjs --months 2 [--show-browser] [--post]   =   node connect.mjs --provider hapoalim ...
if (!process.argv.includes("--provider")) process.argv.push("--provider", "hapoalim");
await import("./connect.mjs");
