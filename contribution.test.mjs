import test from "node:test";
import assert from "node:assert/strict";
import { inspectPatch } from "./collaboration.mjs";

const edit = `diff --git a/app.js b/app.js
index aa..bb 100644
--- a/app.js
+++ b/app.js
@@ -1 +1 @@
-old
+new
\\ No newline at end of file
`;
test("review counts edits, additions and deletions", () => {
  const create = `diff --git a/new.js b/new.js
new file mode 100644
--- /dev/null
+++ b/new.js
@@ -0,0 +1 @@
+hello
`;
  const remove = `diff --git a/old.js b/old.js
deleted file mode 100644
--- a/old.js
+++ /dev/null
@@ -1 +0,0 @@
-hello
`;
  assert.deepEqual(inspectPatch(edit + create + remove), {
    files: ["app.js", "new.js", "old.js"],
    added: 2,
    removed: 2,
  });
});
test("reject unsafe paths, link modes and invalid text changes", () => {
  for (const path of [
    "../app",
    "/app",
    "src/.env.local",
    ".git/config",
    "C:/test",
    "src/../file",
  ])
    assert.throws(() => inspectPatch(edit.replaceAll("app.js", path)), {
      collaborationError: 400,
    });
  for (const patch of [
    edit + edit,
    edit.replace("100644", "120000"),
    edit.replace("+1 @@", "+1,2 @@"),
    edit.replace("+new", "+\x00"),
    edit + "GIT binary patch",
    edit.replace("new", "a".repeat(256000)),
  ])
    assert.throws(() => inspectPatch(patch), { collaborationError: 400 });
});
