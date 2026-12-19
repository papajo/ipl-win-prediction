/** Short codes for every franchise name in the 2008-2019 dataset (names as they were then). */
export const TEAM_CODES: Record<string, string> = {
  "Mumbai Indians": "MI",
  "Chennai Super Kings": "CSK",
  "Kolkata Knight Riders": "KKR",
  "Royal Challengers Bangalore": "RCB",
  "Sunrisers Hyderabad": "SRH",
  "Rajasthan Royals": "RR",
  "Kings XI Punjab": "KXIP",
  "Delhi Daredevils": "DD",
  "Delhi Capitals": "DC",
  "Deccan Chargers": "DCh",
  "Gujarat Lions": "GL",
  "Pune Warriors": "PWI",
  "Kochi Tuskers Kerala": "KTK",
  // The dataset spells this franchise both ways.
  "Rising Pune Supergiant": "RPS",
  "Rising Pune Supergiants": "RPS",
  // Modern IPL franchise names (post-2019; not in the 2008-2019 training categories).
  "Gujarat Titans": "GT",
  "Lucknow Super Giants": "LSG",
  "Punjab Kings": "PBKS",
  "Royal Challengers Bengaluru": "RCB",
};

export function teamCode(name: string): string {
  return TEAM_CODES[name] ?? name;
}
