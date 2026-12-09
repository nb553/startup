# Allergen Audit  
 
 _Might change later, but so far I like this name_


[My Notes](notes.md)

Allergen Audit is a personalized allergen and dietary restrictions recipe manager. Majority of health apps have this feature in a mix of their rigid meal plans and weightloss focus, so it's ineffective when a person's allergies or diet doesn't match popular templates. This app lets users configure allergens and restrictions unique to a person and collaborate multi-person household profiles. The app will automatically flag allergens and suggest safe alternatives when adding a recipe, flag allergens of other household members, and break down unknown packaged foods by ingredients and nutritional facts.  
 
 _A bare bones description of the application when I decided I wanted to do this, not as neat as the elevator pitch_


> [!NOTE]
> This is a template for your startup application. You must modify this `README.md` file for each phase of your development. You only need to fill in the section for each deliverable when that deliverable is submitted in Canvas. Without completing the section for a deliverable, the TA will not know what to look for when grading your submission. Feel free to add additional information to each deliverable description, but make sure you at least have the list of rubric items and a description of what you did for each item.

> [!NOTE]
> If you are not familiar with Markdown then you should review the [documentation](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax) before continuing.

### Elevator pitch

Most health apps are too rigid and focused on mainstream diet plans to properly accommodate real-world medical restrictions and allergies. This platform lets users configure individual allergy and medical profiles, manage household dietary needs collaboratively, filter recipes with substitutions, and check packaged foods against household profiles. This helps minimize frequent label checking and supports safe eating for all household members.
 
_Altered my description a bit to become a nicer elevator pitch_

### Design

![alt text](image.png)  
![alt text](image-1.png)  
![alt text](image-2.png)

The first image is just a rough sketch of what a household dashboard will look like. It deomonstrates how it will list out a recipe with their ingredients, and flag ingredients. If a food has a substitute, it will suggest an alternative that will be safe for the other household members. These are small simple recipes pulled from my actual family. For menudo my mom had to take out carrots and peas because of allergies. With the ice cream recipe she found substitutes that we still use today.  
 
 The second image is also just a bare bones profile to show a user's profile with there allergies and other households they are a part of.  
 
 The third image is an early lookup-page concept. The current lookup supports packaged-food name and barcode searches.

```mermaid
sequenceDiagram
    actor You
    actor Website
    actor Server
    You->>Website: Updates allergy profile and recipe
    Website->>Server: Sends WebSocket request with the new data updated
    Server->>Website: Syncs and updates
    Website->>You: Displays updated profile and recipe across profiles
```
_Drew this up in figma_  
 
### Key features

- **Personalized Allergy Profiles:** Custom configuration to meed vast medical needs and allergies rather than generic highlighters lumped into health apps.  
- **Sync Households:** Multi-profile sharing that allows families to share allergen needs and collaborate instantly when meal planning.  
- **Smart Ingredient and Search Engine:** Filters and flags ingredients and suggests substitutes safe across the household. Search packaged foods and review their ingredient lists.

_Added key features of the application_  

### Technologies

I am going to use the required technologies in the following ways:

- **HTML** - This is where the structure comes in and the basic layout for navigating allergy profiles and recipe manager pages. There will be 4 pages: login, a main dashboard displaying your allergies and household, recipe manager, and lookup tools.
- **CSS** - The actual look of the interface. Visual and contrasting indicators for various profile's allergens and substitutes, clean and simple style, and a responsive interace for mobile and desktop. 
- **React** - This manages the interactivity of the application. Easy user transition between main dashboard, household profiles, recipe editors, and packaged food lookup. Will handle login, profile and household setup, displaying other household members and their profiles. React to each other's profiles and substitutes.
- **Service** - Looks up packaged-food ingredients and handles user preferences, authentication, profile updates, recipe filtering, and household membership.
- **DB/Login** - What will store all this data, including a profile's restrictions, save household members and their profiles, and save substitutions.
- **WebSocket** - Real time connection when multiple household members adds a recipe, adds substitutes, or adds allergens to profile.   
 
 _Added these representations for the app. A lot of it is saving profiles, real time alerts and editing, and checking packaged food ingredient lists._


## 🚀 Specification Deliverable

> [!NOTE]
> Fill in this sections as the submission artifact for this deliverable. You can refer to this [example](https://github.com/webprogramming260/startup-example/blob/main/README.md) for inspiration.

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Git commit requirement)
- [X] Proper use of Markdown
- [X] A concise and compelling elevator pitch
- [X] Description of key features
- [X] Description of how you will use each technology including your 3rd party API and use of WebSocket
- [X] One or more rough sketches of your application. Images must be embedded in this file using Markdown image references.

## 🚀 AWS deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] **Rented EC2 server** - Set up an EC2 instance in AWS to host my production environment.
- [X] **Leased domain name** - Registered burkart260webprogramming.click and pointed it at my EC2 instance via Route 53.
- [X] **Server accessible** from my domain: [https://burkart260webprogramming.click](https://burkart260webprogramming.click) - **Very original name lol**.

_Finally got my domain and IP working after some time. I didn't realize how extensive it is to actually create a domain and all the components that go into it. But rn it works. If I do come across an issue I will reach out again_

## 🚀 HTML deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **HTML pages** - I made 4 pages at first, then at a 5th to actually create an account
- [X] **Proper HTML element usage** - Used header, nav, main, section, article, aside, and footer
- [X] **Links** - Nav menu on every page links to all other pages when needed
- [X] **Text** - - Home page pitch, recipe descriptions, allergy lists, and lookup results all have real content to match my actual roommates and family
- [X] **3rd party API placeholder** - Search form and photo-upload input on the lookup page
- [X] **Images** - Found images and just saved it to my repo
- [X] **Login placeholder** - Login form on the home page, plus a separate account creation page
- [X] **DB data placeholder** - Profile allergy list and household member data
- [X] **WebSocket placeholder** - Household activity feed on the dashboard

## 🚀 CSS deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **Visually appealing colors and layout. No overflowing elements.** - Used a custom navy/teal/cream/coral/yellow palette across the whole app; images and tables are capped with max-width and tables scroll horizontally instead of overflowing on small screens.
- [X] **Use of a CSS framework** - Used Tailwind CSS, installed via npm and configured as a Vite plugin, for layout, spacing, and responsive utility classes on every page.
- [X] **All visual elements styled using CSS** - Every page shares a consistent look through main.css and Tailwind classes: cards, buttons, nav, forms, and tables all styled, not left as raw browser defaults.
- [X] **Responsive to window resizing using flexbox and/or grid display** - Header/footer use flex to stack on narrow screens and go horizontal on wider ones; recipe cards, household cards, and lookup results use CSS grid that reflows from 1 to 3 columns depending on screen width.
- [X] **Use of a imported font** - Imported Playfair Display (headings) and Nunito (body text) from Google Fonts via @import in main.css.
- [X] **Use of different types of selectors including element, class, ID, and pseudo selectors** - Element selectors (body, h1-h4), class selectors (.flagged, .flagged-caution, .card, .btn-primary), an ID selector (#activity-feed), and pseudo selectors (:hover, :focus-visible, :invalid) are all used in main.css.

## 🚀 React part 1: Routing deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **Bundled using Vite** - Installed Vite as a dev dependency and configured package.json with dev/build/preview scripts; ran the app locally with npm run dev and hot reloading.
- [X] **Components** - Converted all 5 HTML pages (Login, Dashboard, Lookup, Profile, Register) into React function components in src/ folders, changing class to className and for to htmlFor; shared styles moved to src/app.css.
- [X] **Router** - Created a React Router with BrowserRouter, Routes, and NavLink that maps /, /dashboard, /profile, /lookup, and /register to their components without full page reloads, plus a NotFound route for unknown paths.

## 🚀 React part 2: Reactivity deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **All functionality implemented or mocked out** - Login/Register write a mocked user session to localStorage and redirect to the dashboard; a RequireAuth wrapper protects the dashboard, profile, and lookup routes and redirects back to login if no session exists. The dashboard's "Add a new recipe" form checks each typed ingredient against a shared ingredient/allergen knowledge base, flags anything unsafe for a household member, and calculates real nutrition totals from scratch instead of hardcoded numbers; those totals update live as recipes are added. A mocked household activity feed uses setInterval to simulate messages that would arrive over a real WebSocket later. The profile page's allergen list, nutrition goals, and household list are all fully editable (add/remove), and persist across reloads via localStorage. The lookup page supports a mocked food search and a mocked label-scan flow (with a simulated loading delay) backed by the same shared ingredient data as the dashboard.
- [X] **Hooks** - useState manages all of the above (recipes, activity feed, allergens, goals, households, form inputs, auth session). useEffect handles the mocked WebSocket interval (with proper cleanup via clearInterval), and persists recipes/allergens/goals/households/auth state to localStorage whenever they change.

## 🚀 Service deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **Node.js/Express HTTP service** - Built an Express service in the `service/` folder running on port 4000, deployed under PM2 on my server.
- [x] **Static middleware for frontend** - Express serves the built frontend with `express.static`, with a fallback to `index.html` for client-side routes.
- [x] **Calls to third party endpoints** - Food Lookup calls Open Food Facts: name search is proxied through my service (that host sends no CORS headers for browsers), product details are fetched by barcode, and my `/api/food/explain` endpoint breaks ingredients down using the Open Food Facts ingredients taxonomy.
- [x] **Backend service endpoints** - Auth endpoints plus per-account allergen and nutrition goal endpoints (`GET`/`PUT /api/my/allergens`, `GET`/`PUT /api/my/goals`), household and recipe endpoints with invite codes and membership checks, and the food search/explain endpoints.
- [x] **Frontend calls service endpoints** - Login, register, logout, and the session check call the auth endpoints; the Profile page loads and saves allergens and goals through the service; Lookup uses the food endpoints.
- [x] **Supports registration, login, logout, and restricted endpoint** - Register, login, and logout all work with a token cookie; `GET /api/user/me` rejects unauthenticated requests with 401. Login with an email that has no account fails instead of creating one.
- [x] **Uses BCrypt to hash passwords** - Passwords are hashed with bcrypt (cost 10) when an account is created and compared with bcrypt at login; plain-text passwords are never stored.


## 🚀 DB deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits) - Simon DB is deployed at simon.burkart260webprogramming.click with its scores and users stored in MongoDB Atlas, the GitHub link is on the startup application's home page, and the database work was committed to GitHub in multiple commits.
- [x] **Stores data in MongoDB** - The startup service stores its application data in MongoDB Atlas. service/database.js connects with the mongodb driver using the credentials in dbConfig.json (kept out of Git and carried to the server by deployService.sh), and service/index.js reads and writes households and their recipes, along with each user's allergens and nutrition goals, through that module instead of in-memory arrays. I verified it locally by registering an account, adding an allergen, and letting the dashboard create a household, then restarting the service and confirming everything was still there, and verified it again after deploying to production.
- [x] **Stores credentials in MongoDB** - User credentials are stored in the MongoDB user collection. Registration inserts a user document with the email, a bcrypt-hashed password, and an auth token; login reads the document, checks the password, and saves a new token back to it; logout removes the token from the document so the old cookie no longer authenticates.

### Image storage decision

Profile and recipe images use Multer for multipart uploads and are stored as base64 data in a separate MongoDB `upload` collection, with only the upload ID referenced by the user or recipe. This keeps images persistent across deployments because they live in MongoDB rather than on the server's filesystem. `deployService.sh` also preserves the service directory, including the local food database and installed dependencies. MongoDB storage avoids introducing an S3 bucket and credentials for this app. Uploads accept JPEG, PNG, or WebP files up to 2 MB, and image access is restricted to the owner or the recipe's household.


## 🚀 WebSocket deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits) - Simon WebSocket is deployed to my production environment, my application displays my name with a link to my GitHub repository, and my work is committed to GitHub in separate commits for the service, the Vite configuration, and the frontend.
- [x] **Backend listens for WebSocket connection** - service/peerProxy.js creates a WebSocketServer and attaches it to the HTTP server in service/index.js. It forwards every message it receives to all connected clients except the sender, and it pings clients every 10 seconds and terminates connections that stop responding so dead connections do not pile up.
- [x] **Frontend makes WebSocket connection** - src/shared/householdNotifier.js opens a WebSocket connection to /ws when it is imported and manages sending and receiving events. During development, vite.config.js proxies /ws requests to ws://localhost:4000 so the connection reaches my service.
- [x] **Data sent over WebSocket connection** - The Dashboard broadcasts an event when a recipe is added or deleted, and the Profile broadcasts an event when my allergens are saved. Every event carries the sender's name, the event type, the household id, and the recipe name when the event is about a recipe.
- [x] **WebSocket data displayed** - The Dashboard registers a handler with the notifier. When an event arrives from another member of my household, it is displayed in the Household Activity feed and the recipe board refreshes immediately without reloading the page. Events from other households are ignored.
- [x] **Application is fully functional** - The activity feed shows real actions taken by real household members in real time, and recipes and allergen changes propagate to other members live. There are no mocks or placeholder features.
