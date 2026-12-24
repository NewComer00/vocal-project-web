import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("project license is LGPL-3.0-or-later with complete license texts and compliant demo assets", () => {
  const license = fs.readFileSync(path.join(root, "LICENSE"), "utf8");
  assert.match(license, /SPDX-License-Identifier: LGPL-3\.0-or-later/);
  assert.match(license, /GNU LESSER GENERAL PUBLIC LICENSE/);
  assert.match(license, /GNU GENERAL PUBLIC LICENSE/);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.license, "LGPL-3.0-or-later");

  const uta = fs.readFileSync(path.join(root, "web/licenses/UtaFormatix3-LICENSE.md"), "utf8");
  assert.match(uta, /Apache License/);
  assert.match(uta, /Version 2\.0/);
  assert.match(uta, /limitations under the License/);

  const thirdParty = fs.readFileSync(path.join(root, "THIRD_PARTY.md"), "utf8");
  assert.match(thirdParty, /LGPL-3\.0-or-later/);
  assert.match(thirdParty, /LGPLv3/);
  assert.doesNotMatch(thirdParty, /abstract_1|song_mingtian|明天会更好|死了都要爱/);

  const demoDir = path.join(root, "web/demo");
  const demos = fs.readdirSync(demoDir).filter((f) => f.endsWith(".mp3")).sort();
  assert.deepEqual(demos, [
    "chunxiao_female.mp3",
    "dengguanquelou_male.mp3",
    "jingyesi_female.mp3",
    "xiangsi_male.mp3",
  ]);
  for (const f of demos) {
    assert.ok(fs.statSync(path.join(demoDir, f)).size > 10000);
  }
  const html = fs.readFileSync(path.join(root, "web/index.html"), "utf8");
  assert.match(html, /<title>虚拟歌姬中文调教小助手<\/title>/);
  assert.doesNotMatch(html, /虚拟歌姬 中文调教 小助手/);
  assert.match(html, /LGPL-3\.0-or-later/);
});
