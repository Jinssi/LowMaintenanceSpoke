import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

export const diagrams = [
    { id: "architecture", title: "Architecture" },
    { id: "traffic-flows", title: "Traffic flows" },
    { id: "sre-operations", title: "SRE operations" },
];

export const diagramSchema = {
    type: "object",
    additionalProperties: false,
    required: ["diagram"],
    properties: { diagram: { type: "string", enum: diagrams.map(({ id }) => id) } },
};

export function validateDiagram(input) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some((key) => key !== "diagram") ||
        !diagrams.some(({ id }) => id === input.diagram)) {
        throw new Error("Choose architecture, traffic-flows or sre-operations.");
    }
    return input.diagram;
}

export async function readDiagram(workspace, input) {
    const id = validateDiagram(input);
    const sourcePath = join(workspace, "docs", `${id}.mmd`);
    try {
        const [source, svg, png] = await Promise.all([
            readFile(sourcePath, "utf8"),
            stat(join(workspace, "docs", `${id}.svg`)),
            stat(join(workspace, "docs", `${id}.png`)),
        ]);
        if (!svg.isFile() || !png.isFile()) throw new Error("Rendered images must be files.");
        return {
            id,
            title: diagrams.find((diagram) => diagram.id === id).title,
            source,
            sourcePath,
            svgPath: join(workspace, "docs", `${id}.svg`),
            pngPath: join(workspace, "docs", `${id}.png`),
        };
    } catch (error) {
        throw new Error(`Cannot read diagram ${id}: ${error.message}`, { cause: error });
    }
}

const assets = new Map([
    ["/", ["index.html", "text/html; charset=utf-8"]],
    ["/style.css", ["style.css", "text/css; charset=utf-8"]],
    ["/client.js", ["client.js", "text/javascript; charset=utf-8"]],
]);

export async function createViewer(workspace, reportError = () => {}) {
    const server = createServer((request, response) => {
        void handle(request, response).catch((error) => {
            reportError(error);
            send(response, 500, "application/json", JSON.stringify({ error: error.message }));
        });
    });
    let origin;

    function send(response, status, type, body) {
        response.writeHead(status, {
            "Content-Type": type,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Content-Security-Policy": "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'",
        });
        response.end(body);
    }

    async function handle(request, response) {
        if (`http://${request.headers.host}` !== origin ||
            (request.headers.origin && request.headers.origin !== origin)) {
            send(response, 403, "text/plain", "Only same-origin requests are allowed.");
            return;
        }
        if (request.method !== "GET") {
            response.setHeader("Allow", "GET");
            send(response, 405, "text/plain", "Use GET.");
            return;
        }
        const url = new URL(request.url, origin);
        const asset = assets.get(url.pathname);
        if (asset) {
            send(response, 200, asset[1], await readFile(new URL(asset[0], import.meta.url)));
            return;
        }
        if (url.pathname === "/api/diagrams" && !url.search) {
            send(response, 200, "application/json", JSON.stringify(diagrams));
            return;
        }
        const match = /^\/diagrams\/(architecture|traffic-flows|sre-operations)\.(json|svg|png|mmd)$/.exec(url.pathname);
        if (!match || url.search) {
            send(response, 404, "text/plain", "Unknown diagram or resource.");
            return;
        }
        const [, id, format] = match;
        if (format === "json") {
            send(response, 200, "application/json", JSON.stringify(await readDiagram(workspace, { diagram: id })));
            return;
        }
        const types = { svg: "image/svg+xml", png: "image/png", mmd: "text/plain; charset=utf-8" };
        send(response, 200, types[format], await readFile(join(workspace, "docs", `${id}.${format}`)));
    }

    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            server.removeListener("error", reject);
            resolve();
        });
    });
    server.on("error", reportError);
    origin = `http://127.0.0.1:${server.address().port}`;
    return {
        url: origin,
        close: () => new Promise((resolve, reject) => {
            server.close((error) => error ? reject(error) : resolve());
            server.closeAllConnections();
        }),
    };
}
