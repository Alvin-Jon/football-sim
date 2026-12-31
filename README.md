# Football Sim

This repository contains a TypeScript football-match simulation prototype and a
Fastify server scaffold. The match tick now coordinates player decisions,
movement, ball interactions, and goalkeeper behavior. This document describes
the current code rather than an intended or future feature set.

## What is here

### Match and player model

The simulation domain is under `src/modules/football-simulation/`. It defines
teams, players and their attributes, formations, match/player state, pitch
coordinates, the ball, match phases, and decision/action result types.

`MatchInitializationService` validates that each team has 11 players and 11
formation slots, unique player and slot IDs, exactly one goalkeeper slot, and
integer pace values from 1 to 20. It also requires the configured set-piece
taker to belong to the team and validates the corner-attacker count. It assigns
players to slots by position, creates their initial states, sets the ball at
the pitch centre, and sets the first-half directions. Seven formations are
supplied under `src/modules/football-simulation/formations/`: 3-4-3, 4-1-2-3,
4-2-3-1 (CM), 4-2-3-1 (DM), 4-3-3, 4-4-2, and 4-4-2 diamond.

The match clock and `MatchEngineService` support explicit match-state
transitions: start, finish the first half, start the second half, finish, and
advance a tick. A tick updates movement and stamina, advances the clock and
ball, and delegates football decisions and action resolution to
`MatchActionService`. Player movement uses pace, acceleration, stamina state,
and target positions; pitch helpers provide dimensions, distance, direction
transforms, and position clamping.

### Football behavior systems

The following systems are implemented as services and exported from
`src/modules/football-simulation/index.ts`:

- **Decision-making:** generates on-ball and off-ball options; scores actions
  using player attributes, personality, traits, situation, passing lanes,
  movement space, and defensive context; and caches decisions until expiry or
  invalidation.
- **Action execution:** starts and tracks movement-oriented actions, including
  support, runs, pressing, marking, tracking back, and moving to intercept.
  The match action coordinator also dispatches passes, crosses, shots, dribbling,
  tackles, and holding the ball to their corresponding behaviors.
- **Ball handling and flight:** assigns/releases possession, follows a
  controlling player, deflects the ball, simulates horizontal and vertical
  motion, and predicts a trajectory without mutating the match ball.
- **Passing, receiving, and shooting:** calculate execution accuracy and ball
  velocity, model receiving/control outcomes, and calculate shot xG. Shooting
  now also produces inaccuracy, post-shot xGOT-style outcomes, shot blocks,
  headers, volleys, clearances, and set-piece penalties.
- **Interceptions:** predicts ball flight and selects a reachable interception
  point based on player movement estimates and attributes.
- **Goalkeeping:** calculates positioning, predicts shots on goal, chooses
  goalkeeper decisions, evaluates save chances, executes catches/parries/
  punches, selects a distribution target, and maintains goalkeeper statistics.
- **Positioning and player traits:** provides formation-position preferences
  and attribute/action influences, including Workhorse pressing and stamina
  behavior, Dictates Tempo passing support, and coordinated offside traps.
- **Match rules and restarts:** models fouls, cards, offside decisions,
  throw-ins, corners, free kicks, penalties, kick-offs, and
  goalkeeper free-kick or distribution decisions.
- **Statistics and ratings:** records possession, passes and pass calibration,
  shots and xG, goals, assists, carries, dribbles, tackles and duel breakdowns,
  interceptions, blocks, clearances, fouls/cards, offsides, penalties, and
  detailed goalkeeper outcomes. Match ratings freeze when a player is
  substituted off or sent off; inactive players receive no further player
  statistics, and substitutes are rated once they enter the pitch.

The football model uses a 105-by-68 pitch, 20 ticks per second by default, and
constants for movement, ball physics, passing, receiving, shooting,
interceptions, and goalkeeper behavior.

### Teams and players

The repository contains handcrafted teams, generated teams, imported/real-team
data, and a competition team index in `src/db/teams/`. Generated teams use
random attributes, personalities, formations, tactics, and set-piece takers.

`src/db/real_players/import-players.ts` converts CSV player data into the
simulation's `Player` model. It maps FC26 positions and playstyles to the
domain's positions and traits, derives all gameplay attributes, scales the
source 1-99 ratings to the simulation's 1-20 scale, and writes a JSON player
dataset. `load-players.ts` loads that JSON and `get-players.ts` contains a
small club/player lookup example.

### Match managers

`src/modules/Manager-sim/` contains the manager seat, manager profiles, and
rule-based and optional AI-backed managers. Profiles influence squad selection,
formation preferences, tactics, player valuation, and substitution thresholds.
`createManagerSides` uses the Pragmatist profile by default; callers can supply
different profiles or an `AskModel` callback for AI decisions. Invalid AI
responses fall back to the profile's rule manager. Poor-form substitutions are
only considered after that player has accumulated 30 minutes on the pitch.
The profile's confidence dial scales how much a player's natural-position
rating and manager fit affect poor-form decisions and substitution value.
The manager seat validates tactical, substitution, and formation changes and
records every action and result in its log.
`npm run simulate` demonstrates two managers for Barcelona and Liverpool,
including their imported benches and away-side nerves. Pass profile names after
`--` to choose each side's manager, for example
`npm run simulate -- idealist firebrand`; either side defaults to Pragmatist.
The `balanced` profile is a baseline without attribute or trait preferences,
while retaining confidence-based valuation and profile substitution behavior.
The `counterattacker` profile favors pace, agility, shooting, Workhorse and
Creator traits, and prefers 4-2-3-1 (CM) or 4-4-2.

### Server scaffold

`src/server.ts` starts Fastify on port `5050` by default, and `src/app.ts`
autoloads external plugins, application plugins, and routes. The server
configures logging, request timeouts, error handling, and a rate-limited 404
handler. The external plugin directory contains configuration for CORS,
Helmet, rate limiting, sensible utilities, environment loading, and Swagger
UI at `/docs`.

## Known gaps in the current implementation

These are gaps in the code as it stands, not assumptions about intended
product requirements:

1. **Match progression is caller-controlled.** The engine does not automatically
   stop at 45 or 90 minutes, transition to half-time, or finish a match. The
   caller must make those transitions. There is no stoppage-time or extra-time
   phase state, or penalty shootout.
2. **Restart and rule coverage is incomplete.** The central action loop includes
   fouls, cards, offsides, throws, corners, free kicks, penalties,
   and kick-offs. Substitutions are available through the manager seat and the
   scripted manager demo, but there is no complete competition rules engine.
   The implemented rules remain probabilistic and use simplified in-match
   outcomes.
3. **Goal-event and match-history coverage is limited.** Match events are stored
   in memory for goals, fouls, cards, offsides, and penalties, but there is no
   durable timeline or public match API.
4. **The server has no application API yet.** The current repository contains
   no route files or application-plugin files. The Fastify scaffold and Swagger
   UI are present, but there are no implemented HTTP endpoints for managing
   teams, matches, or simulation state.
5. **Persistence, authentication, and live transport are inactive.** The
   database, authentication, and Socket.IO plugin source currently consists
   of commented-out code. The match state is in-memory and there is no
   persistence or live match broadcasting.
6. **Some player fields are not consumed by gameplay.** `condition`,
   `matchFitness`, `injuryProneness`, `concentration`, goalkeeper
   `commandOfArea` and `communication`, and the commented-out leadership and
   long-ball fields are currently not active gameplay inputs.
7. **Validation and automated test coverage are limited.** Initialization
   validates roster shape, pace, set-piece taker, and corner-attacker count,
   but does not validate every player attribute or team field. `package.json`
   has build and simulation scripts but no automated test or lint script.

## Running the current code

Install dependencies with `npm install`, then use:

```sh
npm run dev       # Start the Fastify server in watch mode
npm run build     # Type-check and compile TypeScript into dist/
npm start         # Start the compiled server
npm run simulate  # Run the scripted match (optional home/away profiles)
npm run simulate -- idealist firebrand
npm run simulate-h # Run the headless multi-match simulation
npm run season -- 1 2 season-results.json
                  # Seed, legs (1 or 2), and output JSON path
npm run horizon-cup -- 1 horizon-cup-results.json
                  # Seed and output JSON path; defaults to four workers
```

### Full season

`npm run season -- [seed] [legs] [output]` runs every team in
`COMPETITION_TEAMS` in a league season. It includes every handcrafted team,
imported/real team, and generated team.

- Default seed: `1`
- Default legs: `2` (home-and-away double round robin)
- Default output: `season-results.json`

At the end of the season, the runner prints and saves:

- final league standings
- top 10 players by average match rating
- top 10 goalscorers
- top 10 assist providers
- top 5 defenders
- top 5 goalkeepers
- a 4-3-3 team of the season

`src/scripts/simulate-match.ts` creates a TUI match between Barcelona and
Liverpool, selects each team's strongest XI and bench, and runs each selected
rule-based manager at kickoff, halftime, and periodic stoppages. It accepts
optional home and away profile names (`pragmatist`, `idealist`, `firebrand`,
`guardian`, `balanced`, or `counterattacker`), in that order; omitted profiles
default to `pragmatist`. For example:

```sh
npm run simulate -- idealist firebrand
```

The headless script accepts match count and seed arguments, for example:

```sh
npm run simulate-h -- 3 1
npm run simulate-h -- 3 1 swap
```

The optional third argument swaps the home and away comparison sides.
The standalone CSV importer can be run with:

```sh
npx tsx src/db/real_players/import-players.ts <input.csv> [output.json] [minOverall]
```

`npm run horizon-cup -- [seed] [output]` runs the seeded knockout cup using
the final standings in `season-results.json`. It plays preliminary fixtures,
then the Round of 16, quarter-finals, semi-finals, and final. Each round is
completed before the next begins, with at most four matches dispatched at once.
Level matches go straight to a separate penalty shootout. Results include every
match score, referee personality, match events and team statistics, aggregate
team/player statistics, and cup awards. `WORKERS` can set a different pool size.

## Main code map

- `src/modules/football-simulation/services/` — match, movement, decision,
  ball, passing, shooting, interception, and goalkeeper services.
- `src/modules/Manager-sim/` — manager view, validated actions, formation
  selection, and rule-based match decisions.
- `src/modules/football-simulation/types/` and `constants/` — simulation
  data contracts and tuning values.
- `src/modules/football-simulation/formations/` — all supplied formations.
- `src/db/teams/` — handcrafted, imported, and generated team datasets.
- `src/db/real_players/` — real-player CSV import and JSON loading utilities.
- `src/tui/` — blessed terminal pitch, lineup, scoreboard, statistics, and
  player views.
- `src/scripts/simulate-match.ts` — scripted two-half match simulation.
- `src/scripts/simulate-headless.ts` — deterministic aggregate match analysis.
- `src/server.ts`, `src/app.ts`, and `src/plugins/external/` — Fastify
  bootstrap and server plugins.
