// npm run build -> compiles the WASM and inlines it into docs/index.html (served by GitHub Pages)
import {execSync} from "child_process"; import fs from "fs";
execSync("npx asc assembly/index.ts -o voice2py.wasm --runtime stub --exportRuntime -O3 --noAssert",{stdio:"inherit"});
fs.mkdirSync("docs",{recursive:true});
fs.copyFileSync("voice2py.wasm","docs/voice2py.wasm");
fs.writeFileSync("docs/index.html",fs.readFileSync("index.template.html","utf8").replace("__WASM__",fs.readFileSync("voice2py.wasm").toString("base64")));
