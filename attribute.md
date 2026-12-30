# Player Attributes

This documents how `PlayerAttributes` currently affect the simulation. Most skill
ratings use a 1–20 scale. Current stamina during a match is a separate 0–100
player-state value. Goalkeeper skills are generally zero for outfield players.

An attribute can affect action selection, the action's execution, or both. A
listed effect does not mean the attribute is used in every situation.
Current roster initialization sets condition and match fitness to 100 and
derives injury proneness from stamina; these values are not yet used by gameplay.

## Roster sources

Generated teams create attributes directly on the 1-20 simulation scale. For
real-player imports, `src/db/real_players/import-players.ts` first combines
source FC26 fields into each domain attribute on a 1-99 scale, then converts
those values to the 1-20 scale using:

```text
20 = 99, 1 = 1
```

The importer also derives personality and player traits from the source data,
records extra metadata such as age, height, weak foot, club, nationality,
secondary positions, overall, and potential, and writes the converted players
to JSON for loading at runtime.

## Physical

| Attribute | Current gameplay effect |
|---|---|
| **Pace** | Sets a player's maximum movement speed. It also affects estimated speed when defenders pursue passes, interceptions, and shot blocks. |
| **Acceleration** | Controls how quickly a player reaches their desired movement speed; also affects interception pursuit. |
| **Stamina** | Scales stamina drain and recovery: higher ratings drain more slowly and recover faster. The player's current stamina then reduces movement speed and pursuit ability as they tire. |
| **Strength** | Contributes to take-on and shielding duels, shot power, aerial contests, hard-tackle decisions, and the distance of headed clearances. |
| **Agility** | Improves the score for choosing to dribble, contributes to take-on and shielding duels, and slightly improves shot-block chance. |
| **Jumping** | Determines maximum aerial reach and contributes to winning aerial contests. |
| **Condition** | Stored on the player but not currently read by match gameplay. |
| **Match fitness** | Stored on the player but not currently read by match gameplay. |
| **Injury proneness** | Stored on the player but not currently used; the simulation has no active injury system. |

## Technical

| Attribute | Current gameplay effect |
|---|---|
| **Passing** | Influences choosing passes and their execution accuracy. Short passes use passing; through balls combine passing with vision. Long passes use the optional long-passing rating when provided, otherwise passing, with vision contributing in either case. |
| **Long passing** | Optional specialist rating for long-pass accuracy. If omitted, long passes use the player's passing rating. |
| **Shooting** | Influences choosing to shoot and foot-shot accuracy and power. |
| **Crossing** | Influences choosing a cross and affects the cross's target error and launch speed. |
| **Dribbling** | Influences choosing to dribble and the carrier's strength in take-on and shielding duels. Along with ball control, it improves carrying speed and reduces heavy-touch risk. |
| **Ball control** | Influences dribbling decisions, receiving control chance, and shielding/take-on duels. Along with dribbling, it improves carrying speed and reduces heavy-touch risk. |
| **Tackling** | Influences tackle decisions and defensive duel success; it also affects the chance of winning a clean tackle. |
| **Heading** | Contributes to aerial-contest strength and controls headed-shot accuracy and power. It also affects the aim and pace of headed clearances. |
| **Work rate** | Scales tackle cooldowns and defensive decision re-evaluation intervals; higher work rate shortens them. It also increases the score for tracking back. |
| **Set piece** | Combined with crossing for corner delivery, with crossing and passing for free-kick delivery, and with shooting for penalty execution. It also helps select a penalty taker; the team's configured set-piece taker remains preferred for corners and free kicks when available. |

Dribble attempts are opened when a dribbling carrier runs toward a defender within 6 metres and a 45-degree forward cone. A resolved attempt is won when the carrier keeps possession and gets more than 3 metres ahead of that defender, or beats a defender in a take-on duel. Losing possession to the defending team counts as an attempt without a win. Attempts abandoned by a pass, shot, or defender backing off expire uncounted. Heavy touches are tracked separately; pressured heavy touches can join an open attempt, but a heavy touch while waiting to release the ball is not a take-on attempt.

Proximity-only take-ons add a small rating impact: +0.05 to the duel component for a win and -0.05 for a loss, before the player's role weight and final rating conversion. Attempts already represented by a take-on duel or pressured-heavy-touch rating are excluded from this extra impact.

## Mental

| Attribute | Current gameplay effect |
|---|---|
| **Vision** | Improves pass and cross action scores. It contributes 40% of the effective rating for through-ball accuracy and 25% for long-ball accuracy; it does not affect short-pass accuracy. |
| **Decisions** | Influences action scores, including passing, shooting, crossing, and tackling. It also contributes to receiving control, interception, and defensive-recovery evaluations. |
| **Positioning** | Helps choose movement and defensive actions. It also contributes to interception and pass-lane chances, shot blocking, aerial contests, and goalkeeper save chance. |
| **Anticipation** | Improves pressing, tackling, marking, and interception evaluations. It also improves reaction time and chances in interceptions, receiving, shot blocking, and aerial contests. |
| **Composure** | Improves shot accuracy, receiving control, and pass accuracy under pressure. It also affects ball-holding time and contributes to the carrier's take-on and shielding duel rating. |
| **Aggression** | Encourages pressing and hard-tackle decisions, lowers the threshold for committing to a tackle, and contributes when defending against a shielding carrier. It does not directly increase the clean-tackle share. |
| **Teamwork** | Supports runs and movement, adds a small bonus to pass decisions, and contributes to coordinated pressing and defensive coverage. |
| **Concentration** | Currently has no effective gameplay impact. It appears in a reaction-priority helper that is not called. |
| **Leadership** | Not an active attribute; it is commented out in the player-attribute type. |

## Goalkeeping

| Attribute | Current gameplay effect |
|---|---|
| **Reflexes** | Improves dive speed and save chance; it also adds to the chance of parrying. |
| **Handling** | Improves catch chance. A keeper is more likely to choose a catch when handling is at least 14 and the ball is within the catch-speed limit. |
| **One-on-ones** | A keeper needs a rating of at least 8 to rush out at a nearby attacker carrying the ball toward goal. |
| **Aerial ability** | Improves punch saves and is used to decide whether the keeper claims a nearby aerial ball or punches it. |
| **Command of area** | Stored on the player but not currently read by match gameplay. |
| **Communication** | Stored on the player but not currently read by match gameplay. |

## Gameplay traits

| Trait | Current gameplay effect |
|---|---|
| **WORKHORSE** | Extends press-engagement range, increases formation roam radius by 20%, improves press/tracking-back/support scores, and increases running stamina drain by 15%. |
| **DICTATES_TEMPO** | A supporting midfielder can find a passing angle and call for the ball; the carrier gets a bonus for a clean pass to that caller and a one-second hold limit for the call. Calls last 2.5 seconds and have a 15-second cooldown. |
| **OFFSIDE_TRAPPER** | Can initiate a coordinated defensive step-up when no team-level trap setting is specified. `TeamTactics.offsideTrap: true` enables the behavior for the back line; `false` disables it. The trap lasts 1.5 seconds and has a 10-second cooldown. |

## Related implementation

- [Attribute definitions](src/modules/football-simulation/types/player.types.ts)
- [Team tactics](src/modules/football-simulation/types/team.types.ts)
- [Decision scoring](src/modules/football-simulation/services/decision-evaluation.service.ts)
- [Trait scoring](src/modules/football-simulation/services/player-traits.service.ts) · [tempo calls](src/modules/football-simulation/services/dictate-tempo.service.ts) · [offside traps](src/modules/football-simulation/services/offside-trap.service.ts)
- [Movement and stamina](src/modules/football-simulation/services/player-movement.service.ts) · [stamina service](src/modules/football-simulation/services/player-stamina.service.ts)
- [Passing](src/modules/football-simulation/services/passing.service.ts) · [receiving](src/modules/football-simulation/services/receiving.service.ts) · [shooting](src/modules/football-simulation/services/shooting.service.ts)
- [Duels](src/modules/football-simulation/services/tackle-duel.service.ts) · [interceptions](src/modules/football-simulation/services/interception.service.ts) · [aerial contests](src/modules/football-simulation/services/aerial-duel.service.ts)
- [Goalkeeper decisions](src/modules/football-simulation/services/goalkeeper-decision.service.ts) · [saves](src/modules/football-simulation/services/goalkeeper-save.service.ts)


