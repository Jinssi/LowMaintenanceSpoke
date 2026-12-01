const byId = (id) => document.getElementById(id);
const image = byId("diagram");
const status = byId("status");
let selected = "architecture";
let zoom = null;
let generation = 0;

function notify(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
}

async function json(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Cannot load ${url}: ${await response.text()}`);
    }
    return response.json();
}

function resize() {
    if (!image.naturalWidth) return;
    const scale = zoom ?? Math.min(1, byId("viewport").clientWidth / image.naturalWidth);
    image.style.width = `${Math.round(image.naturalWidth * scale)}px`;
    byId("zoom").textContent = zoom === null ? "Fit" : `${Math.round(scale * 100)}%`;
}

async function load() {
    const current = ++generation;
    const id = selected;
    notify("Reading repository files...");
    image.hidden = true;
    try {
        const data = await json(`/diagrams/${id}.json`);
        if (current !== generation) return;
        byId("diagram-title").textContent = data.title;
        byId("source").textContent = data.source;
        byId("source-path").textContent = `docs/${id}.mmd`;
        for (const [link, extension] of [["svg-link", "svg"], ["png-link", "png"], ["source-link", "mmd"]]) {
            byId(link).href = `/diagrams/${id}.${extension}`;
            byId(link).download = `${id}.${extension}`;
        }
        document.querySelectorAll("nav button").forEach((button) => {
            button.setAttribute("aria-pressed", String(button.dataset.diagram === id));
        });
        image.alt = `${data.title} for the Low-maintenance Azure Container Apps spoke`;
        image.onload = () => {
            if (current !== generation) return;
            image.hidden = false;
            resize();
            notify(`Showing docs/${id}.${byId("format").value}. Source read from the repository.`);
        };
        image.onerror = () => {
            if (current === generation) notify(`Cannot display the ${byId("format").value.toUpperCase()} image. Check the rendered file and refresh.`, true);
        };
        image.src = `/diagrams/${id}.${byId("format").value}`;
    } catch (error) {
        if (current === generation) notify(error.message, true);
    }
}

function changeZoom(delta) {
    const fit = Math.min(1, byId("viewport").clientWidth / (image.naturalWidth || 1));
    zoom = Math.min(4, Math.max(.1, (zoom ?? fit) + delta));
    resize();
}

byId("zoom-in").onclick = () => changeZoom(.25);
byId("zoom-out").onclick = () => changeZoom(-.25);
byId("fit").onclick = () => { zoom = null; resize(); };
byId("refresh").onclick = load;
byId("format").onchange = load;
new ResizeObserver(resize).observe(byId("viewport"));

async function initialize() {
    try {
        const diagrams = await json("/api/diagrams");
        for (const diagram of diagrams) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = diagram.title;
            button.dataset.diagram = diagram.id;
            button.setAttribute("aria-pressed", String(diagram.id === selected));
            button.onclick = () => {
                selected = diagram.id;
                zoom = null;
                void load();
            };
            byId("diagrams").append(button);
        }
        await load();
    } catch (error) {
        notify(error.message, true);
    }
}

void initialize();
