import { getSquad } from "./load-players.js";


//get a specific play in a team

const getPlayer = (team: any, player_name: string) => {
  const squad = getSquad(team);
  return squad.find((player: any) => player.name.includes(player_name.slice(0, 5)));
};

console.log(getSquad("Paris saint-german").splice(0, 11));

//console.log(getPlayer("Real Madrid", "K. Mbappé"));