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
  assert.match(thirdParty, /abstract_1\.mp3/);
  assert.match(thirdParty, /vocal_mingtian\.mp3/);
  assert.doesNotMatch(thirdParty, /song_mingtian|死了都要爱/);

  const demoDir = path.join(root, "web/demo");
  const demos = fs.readdirSync(demoDir).filter((f) => f.endsWith(".mp3")).sort();
  assert.deepEqual(demos, [
    "abstract_1.mp3",
    "abstract_2.mp3",
    "abstract_3.mp3",
    "abstract_4.mp3",
    "abstract_5.mp3",
    "chunxiao_female.mp3",
    "dengguanquelou_male.mp3",
    "jingyesi_female.mp3",
    "vocal_mingtian.mp3",
    "vocal_molihua.mp3",
    "vocal_songbie.mp3",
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
