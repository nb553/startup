const HouseholdEvent = {
    System: 'system',
    RecipeAdded: 'recipeAdded',
    RecipeDeleted: 'recipeDeleted',
    RecipeUpdated: 'recipeUpdated',
    AllergensChanged: 'allergensChanged',
};

class EventMessage {
    constructor(from, type, value) {
        this.from = from;
        this.type = type;
        this.value = value;
    }
}

class HouseholdEventNotifier {
    events = [];
    handlers = [];

    constructor() {
        const port = window.location.port ? `:${window.location.port}` : '';
        const protocol = window.location.protocol === 'http:' ? 'ws' : 'wss';
        this.socket = new WebSocket(`${protocol}://${window.location.hostname}${port}/ws`);
        this.socket.onopen = (event) => {
            this.receiveEvent(new EventMessage('Allergen Audit', HouseholdEvent.System, { msg: 'connected' }));
        };
        this.socket.onclose = (event) => {
            this.receiveEvent(new EventMessage('Allergen Audit', HouseholdEvent.System, { msg: 'disconnected' }));
        };
        this.socket.onmessage = async (msg) => {
            try {
                const event = JSON.parse(await msg.data.text());
                this.receiveEvent(event);
            } catch { }
        };
    }

    broadcastEvent(from, type, value) {
        const event = new EventMessage(from, type, value);
        this.socket.send(JSON.stringify(event));
    }

    addHandler(handler) {
        this.handlers.push(handler);
    }

    removeHandler(handler) {
        this.handlers = this.handlers.filter((h) => h !== handler);
    }

    receiveEvent(event) {
        this.events.push(event);

        this.handlers.forEach((handler) => {
            handler(event);
        });
    }
}

const HouseholdNotifier = new HouseholdEventNotifier();
export { HouseholdEvent, HouseholdNotifier };
