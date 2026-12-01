import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { get } from "node:http";
import { createViewer, diagrams, readDiagram, validateDiagram } from "./viewer.mjs";

const workspace = fileURLToPath(new URL("../../../", import.meta.url));

test("reads the exact repository source and rendered files for every diagram", async () => {
    for (const { id } of diagrams) {
        const result = await readDiagram(workspace, { diagram: id });
        assert.equal(result.source, await readFile(join(workspace, "docs", `${id}.mmd`), "utf8"));
        assert.equal(result.pngPath, join(workspace, "docs", `${id}.png`));
        assert.equal(result.id, id);
    }
});

test("rejects unknown diagrams, traversal and extra action properties", () => {
    for (const input of [null, [], {}, { diagram: "../README" }, { diagram: "architecture", path: "README.md" }]) {
        assert.throws(() => validateDiagram(input), /Choose/);
    }
});

test("serves only allowlisted resources and rejects cross-origin requests", async (t) => {
    const viewer = await createViewer(workspace);
    t.after(() => viewer.close());
    for (const path of ["/", "/style.css", "/client.js", "/api/diagrams", "/diagrams/architecture.json",
        "/diagrams/architecture.svg", "/diagrams/architecture.png", "/diagrams/architecture.mmd"]) {
        const response = await fetch(viewer.url + path);
        assert.equal(response.status, 200, path);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
    for (const path of ["/README.md", "/diagrams/unknown.json", "/diagrams/architecture.json?path=secret"]) {
        assert.equal((await fetch(viewer.url + path)).status, 404);
    }
    assert.equal((await fetch(viewer.url, { method: "POST" })).status, 405);
    assert.equal((await fetch(viewer.url, { headers: { Origin: "https://example.com" } })).status, 403);
    const hostStatus = await new Promise((resolve, reject) => {
        const request = get(viewer.url, { headers: { Host: "example.com" } }, (response) => {
            response.resume();
            resolve(response.statusCode);
        });
        request.on("error", reject);
    });
    assert.equal(hostStatus, 403);
});

test("rereads changes without restarting and reports missing files explicitly", async (t) => {
    const root = await mkdtemp(join(tmpdir(), "lowmaint-canvas-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, "docs"));
    for (const extension of ["mmd", "svg", "png"]) {
        await writeFile(join(root, "docs", `architecture.${extension}`), "initial");
    }
    const errors = [];
    const viewer = await createViewer(root, (error) => errors.push(error));
    t.after(() => viewer.close());
    const load = () => fetch(`${viewer.url}/diagrams/architecture.json`);
    assert.equal((await (await load()).json()).source, "initial");
    await writeFile(join(root, "docs", "architecture.mmd"), "changed");
    assert.equal((await (await load()).json()).source, "changed");
    await rm(join(root, "docs", "architecture.png"));
    const response = await load();
    assert.equal(response.status, 500);
    assert.match((await response.json()).error, /Cannot read diagram architecture/);
    assert.equal(errors.length, 1);
    await assert.rejects(readDiagram(root, { diagram: "architecture" }), /Cannot read diagram/);
});
