import { context } from "esbuild";
import { existsSync, readFileSync } from "node:fs";

const membershipEnvironment = process.env.DEEPDIAN_ENVIRONMENT || "prod";
if (!["prod", "test"].includes(membershipEnvironment)) throw new Error("DEEPDIAN_ENVIRONMENT must be prod or test");
const productionConfig = {api:"https://deepdian-api.rrecurengine.com",website:"https://deepdian.rrecurengine.com"};
function testConfiguration() {
  const values = {};
  if (existsSync(".env.test.local")) for (const line of readFileSync(".env.test.local", "utf8").split(/\r?\n/)) {
    const match = /^(DEEPDIAN_TEST_API_URL|DEEPDIAN_TEST_WEBSITE_URL)=(.*)$/.exec(line.trim());
    if (match) values[match[1]] = match[2].trim();
  }
  function origin(key) {
    const raw=process.env[key]||values[key];
    if(!raw)throw new Error(`Test build requires ${key} in private .env.test.local or environment`);
    let url;try{url=new URL(raw)}catch{throw new Error(`Invalid ${key}`)}
    if(url.username||url.password||url.search||url.hash||url.pathname!=="/"||!(url.protocol==="https:"||url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname)))throw new Error(`Invalid ${key}`);
    return url.origin;
  }
  return {api:origin("DEEPDIAN_TEST_API_URL"),website:origin("DEEPDIAN_TEST_WEBSITE_URL")};
}
const membershipConfig=membershipEnvironment==="prod"?productionConfig:testConfiguration();
const isProduction = process.argv[2] === "production";

const buildOptions = {
  define: { __DEEPDIAN_ENVIRONMENT__: JSON.stringify(membershipEnvironment), __DEEPDIAN_BUILD_CONFIG__: JSON.stringify(membershipConfig) },
  entryPoints: ["src/main.ts"],
  bundle: true,
  loader: { ".png": "dataurl", ".jpg": "dataurl" },
  external: ["obsidian"],
  format: "cjs",
  platform: "browser",
  target: "es2022",
  sourcemap: isProduction ? false : "inline",
  minify: isProduction,
  outfile: "main.js",
  logLevel: "info"
};

if (isProduction) {
  const buildContext = await context(buildOptions);
  await buildContext.rebuild();
  await buildContext.dispose();
} else {
  const buildContext = await context(buildOptions);
  await buildContext.watch();
}

