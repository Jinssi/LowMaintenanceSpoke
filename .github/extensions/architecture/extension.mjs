import { fileURLToPath } from "node:url";
import { CanvasError, createCanvas, joinSession } from "@github/copilot-sdk/extension";
import { createViewer, diagramSchema, readDiagram } from "./viewer.mjs";

const workspace = fileURLToPath(new URL("../../../", import.meta.url));
const instances = new Map();

async function withCanvasError(operation) {
    try {
        return await operation();
    } catch (error) {
        throw new CanvasError("architecture_error", error.message);
    }
}

const session = await joinSession({
    canvases: [
        createCanvas({
            id: "lowmaintenance-spoke-architecture",
            displayName: "Spoke architecture",
            description: "Explore the project's architecture, traffic flows and SRE diagrams alongside their Mermaid source.",
            actions: [
                {
                    name: "read_diagram",
                    description: "Read the current Mermaid source and image paths for a project architecture diagram.",
                    inputSchema: diagramSchema,
                    handler: (context) => withCanvasError(() =>
                        readDiagram(workspace, context.input)),
                },
            ],
            open: (context) => withCanvasError(async () => {
                await readDiagram(workspace, { diagram: "architecture" });
                let pending = instances.get(context.instanceId);
                if (!pending) {
                    pending = createViewer(workspace, (error) =>
                        session.log(`Architecture viewer: ${error.message}`, { ephemeral: true }));
                    instances.set(context.instanceId, pending);
                }
                let viewer;
                try {
                    viewer = await pending;
                } catch (error) {
                    instances.delete(context.instanceId);
                    throw error;
                }
                return {
                    title: "Spoke architecture",
                    status: "Repository diagrams and Mermaid source",
                    url: viewer.url,
                };
            }),
            onClose: async (context) => {
                const pending = instances.get(context.instanceId);
                instances.delete(context.instanceId);
                if (pending) await (await pending).close();
            },
        }),
    ],
});

await session.log("Spoke architecture canvas is ready.", { ephemeral: true });
