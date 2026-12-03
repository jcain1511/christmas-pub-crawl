/**
 * Stations the tour builder offers, by region. South East (Kent & East Sussex)
 * only for now; more regions are just more lists.
 *
 * Station data: github.com/davwheat/uk-railway-stations, from Trainline EU's
 * stations data (Open Database Licence).
 */
export interface RegionStation {
  crs: string;
  name: string;
  lat: number;
  lng: number;
}

export const REGIONS = [{ id: "south-east", name: "South East", sub: "Kent & East Sussex" }] as const;
export type RegionId = (typeof REGIONS)[number]["id"];

export const REGION_STATIONS: Record<RegionId, RegionStation[]> = {
  "south-east": [
    { crs: "ADM", name: "Adisham", lat: 51.24135, lng: 1.19928 },
    { crs: "AYP", name: "Albany Park", lat: 51.43538, lng: 0.12596 },
    { crs: "APD", name: "Appledore (Kent)", lat: 51.03329, lng: 0.81658 },
    { crs: "AFK", name: "Ashford International", lat: 51.14335, lng: 0.87517 },
    { crs: "AHS", name: "Ashurst Kent", lat: 51.1286, lng: 0.1523 },
    { crs: "AYL", name: "Aylesford", lat: 51.30138, lng: 0.46596 },
    { crs: "AYH", name: "Aylesham", lat: 51.22718, lng: 1.20968 },
    { crs: "BMG", name: "Barming", lat: 51.2849, lng: 0.47943 },
    { crs: "BNH", name: "Barnehurst", lat: 51.46502, lng: 0.15965 },
    { crs: "BBL", name: "Bat & Ball", lat: 51.2897, lng: 0.19426 },
    { crs: "BAT", name: "Battle", lat: 50.91312, lng: 0.49517 },
    { crs: "BSD", name: "Bearsted", lat: 51.27559, lng: 0.57786 },
    { crs: "BKS", name: "Bekesbourne", lat: 51.2614, lng: 1.13723 },
    { crs: "BEG", name: "Beltring", lat: 51.20465, lng: 0.40352 },
    { crs: "BRK", name: "Berwick (Sussex)", lat: 50.84049, lng: 0.16572 },
    { crs: "BEX", name: "Bexhill", lat: 50.84068, lng: 0.47568 },
    { crs: "BXY", name: "Bexley", lat: 51.44024, lng: 0.14795 },
    { crs: "BXH", name: "Bexleyheath", lat: 51.46349, lng: 0.13347 },
    { crs: "BKL", name: "Bickley", lat: 51.40033, lng: 0.04427 },
    { crs: "BCH", name: "Birchington-On-Sea", lat: 51.3775, lng: 1.3009 },
    { crs: "BIP", name: "Bishopstone (Sussex)", lat: 50.78, lng: 0.0824 },
    { crs: "BKH", name: "Blackheath", lat: 51.46571, lng: 0.00832 },
    { crs: "BRG", name: "Borough Green & Wrotham", lat: 51.29295, lng: 0.3063 },
    { crs: "BSR", name: "Broadstairs", lat: 51.36065, lng: 1.43317 },
    { crs: "BMN", name: "Bromley North", lat: 51.40889, lng: 0.01733 },
    { crs: "BMS", name: "Bromley South", lat: 51.39989, lng: 0.01837 },
    { crs: "BXD", name: "Buxted", lat: 50.99048, lng: 0.13165 },
    { crs: "CBE", name: "Canterbury East", lat: 51.27419, lng: 1.07582 },
    { crs: "CBW", name: "Canterbury West", lat: 51.28428, lng: 1.07461 },
    { crs: "CHG", name: "Charing", lat: 51.2082, lng: 0.78987 },
    { crs: "CRT", name: "Chartham", lat: 51.25696, lng: 1.0183 },
    { crs: "CTM", name: "Chatham", lat: 51.38031, lng: 0.52121 },
    { crs: "CLD", name: "Chelsfield", lat: 51.35661, lng: 0.10833 },
    { crs: "CSW", name: "Chestfield & Swalecliffe", lat: 51.36028, lng: 1.06744 },
    { crs: "CIL", name: "Chilham", lat: 51.24455, lng: 0.97594 },
    { crs: "CIT", name: "Chislehurst", lat: 51.40551, lng: 0.05744 },
    { crs: "CLL", name: "Collington", lat: 50.83927, lng: 0.45714 },
    { crs: "COB", name: "Cooden Beach", lat: 50.83337, lng: 0.4267 },
    { crs: "CWN", name: "Cowden", lat: 51.15563, lng: 0.1099 },
    { crs: "CRY", name: "Crayford", lat: 51.44827, lng: 0.17883 },
    { crs: "COH", name: "Crowborough", lat: 51.04608, lng: 0.18842 },
    { crs: "CWU", name: "Crowhurst", lat: 50.8887, lng: 0.50098 },
    { crs: "CUX", name: "Cuxton", lat: 51.37391, lng: 0.46198 },
    { crs: "DFD", name: "Dartford", lat: 51.44742, lng: 0.21912 },
    { crs: "DEA", name: "Deal", lat: 51.22313, lng: 1.39856 },
    { crs: "DLH", name: "Doleham", lat: 50.91862, lng: 0.61001 },
    { crs: "DVP", name: "Dover Priory", lat: 51.12599, lng: 1.30423 },
    { crs: "DMP", name: "Dumpton Park", lat: 51.34585, lng: 1.42528 },
    { crs: "DNG", name: "Dunton Green", lat: 51.29642, lng: 0.17162 },
    { crs: "EFL", name: "East Farleigh", lat: 51.25511, lng: 0.48498 },
    { crs: "EML", name: "East Malling", lat: 51.28567, lng: 0.44036 },
    { crs: "EBN", name: "Eastbourne", lat: 50.76944, lng: 0.2812 },
    { crs: "EBD", name: "Ebbsfleet International", lat: 51.44353, lng: 0.32138 },
    { crs: "EBR", name: "Edenbridge", lat: 51.20851, lng: 0.0601 },
    { crs: "EBT", name: "Edenbridge Town", lat: 51.20029, lng: 0.06689 },
    { crs: "ESD", name: "Elmstead Woods", lat: 51.4168, lng: 0.04466 },
    { crs: "ELW", name: "Eltham", lat: 51.45559, lng: 0.05227 },
    { crs: "ERI", name: "Eridge", lat: 51.08902, lng: 0.20045 },
    { crs: "ETC", name: "Etchingham", lat: 51.01048, lng: 0.44194 },
    { crs: "EYN", name: "Eynsford", lat: 51.36233, lng: 0.20422 },
    { crs: "FCN", name: "Falconwood", lat: 51.45923, lng: 0.0793 },
    { crs: "FNR", name: "Farningham Road", lat: 51.40134, lng: 0.23553 },
    { crs: "FAV", name: "Faversham", lat: 51.31144, lng: 0.89128 },
    { crs: "FKC", name: "Folkestone Central", lat: 51.08299, lng: 1.16833 },
    { crs: "FKW", name: "Folkestone West", lat: 51.08472, lng: 1.15378 },
    { crs: "FRT", name: "Frant", lat: 51.10432, lng: 0.29403 },
    { crs: "GLM", name: "Gillingham (Kent)", lat: 51.38685, lng: 0.55145 },
    { crs: "GLY", name: "Glynde", lat: 50.85912, lng: 0.07035 },
    { crs: "GRV", name: "Gravesend", lat: 51.44103, lng: 0.36699 },
    { crs: "GNH", name: "Greenhithe for Bluewater", lat: 51.45085, lng: 0.27969 },
    { crs: "GRP", name: "Grove Park", lat: 51.43077, lng: 0.02202 },
    { crs: "HAI", name: "Halling", lat: 51.35217, lng: 0.44571 },
    { crs: "HMT", name: "Ham Street", lat: 51.0682, lng: 0.85459 },
    { crs: "HMD", name: "Hampden Park", lat: 50.79592, lng: 0.27968 },
    { crs: "HRM", name: "Harrietsham", lat: 51.24493, lng: 0.67266 },
    { crs: "HGS", name: "Hastings", lat: 50.8583, lng: 0.57683 },
    { crs: "HYS", name: "Hayes (Kent)", lat: 51.3766, lng: 0.00951 },
    { crs: "HCN", name: "Headcorn", lat: 51.16566, lng: 0.62751 },
    { crs: "HNB", name: "Herne Bay", lat: 51.36444, lng: 1.11831 },
    { crs: "HEV", name: "Hever", lat: 51.18138, lng: 0.09481 },
    { crs: "HIB", name: "High Brooms", lat: 51.14961, lng: 0.27769 },
    { crs: "HGM", name: "Higham", lat: 51.42695, lng: 0.46602 },
    { crs: "HLB", name: "Hildenborough", lat: 51.21458, lng: 0.22788 },
    { crs: "HBN", name: "Hollingbourne", lat: 51.26548, lng: 0.62747 },
    { crs: "HUR", name: "Hurst Green", lat: 51.24455, lng: 0.0044 },
    { crs: "KSN", name: "Kearsney", lat: 51.1494, lng: 1.27157 },
    { crs: "KMS", name: "Kemsing", lat: 51.29725, lng: 0.24742 },
    { crs: "KML", name: "Kemsley", lat: 51.36174, lng: 0.73496 },
    { crs: "KDB", name: "Kidbrooke", lat: 51.46203, lng: 0.0279 },
    { crs: "KCK", name: "Knockholt", lat: 51.34573, lng: 0.13087 },
    { crs: "LEE", name: "Lee", lat: 51.44969, lng: 0.01437 },
    { crs: "LIH", name: "Leigh (Kent)", lat: 51.19406, lng: 0.21118 },
    { crs: "LEN", name: "Lenham", lat: 51.23446, lng: 0.70724 },
    { crs: "LWS", name: "Lewes", lat: 50.87028, lng: 0.01246 },
    { crs: "LGF", name: "Longfield", lat: 51.3965, lng: 0.29999 },
    { crs: "MDB", name: "Maidstone Barracks", lat: 51.27729, lng: 0.51415 },
    { crs: "MDE", name: "Maidstone East", lat: 51.27763, lng: 0.5199 },
    { crs: "MDW", name: "Maidstone West", lat: 51.27031, lng: 0.51576 },
    { crs: "MRN", name: "Marden", lat: 51.17544, lng: 0.49299 },
    { crs: "MAR", name: "Margate", lat: 51.38493, lng: 1.37174 },
    { crs: "MTM", name: "Martin Mill", lat: 51.17064, lng: 1.34799 },
    { crs: "MEP", name: "Meopham", lat: 51.38637, lng: 0.35698 },
    { crs: "MSR", name: "Minster", lat: 51.32917, lng: 1.31711 },
    { crs: "MTG", name: "Mottingham", lat: 51.44025, lng: 0.04996 },
    { crs: "NEH", name: "New Eltham", lat: 51.43801, lng: 0.07095 },
    { crs: "NHE", name: "New Hythe", lat: 51.3124, lng: 0.45508 },
    { crs: "NVH", name: "Newhaven Harbour", lat: 50.7898, lng: 0.05516 },
    { crs: "NVN", name: "Newhaven Town", lat: 50.79489, lng: 0.05463 },
    { crs: "NGT", name: "Newington", lat: 51.35357, lng: 0.66678 },
    { crs: "NSB", name: "Normans Bay", lat: 50.82605, lng: 0.38958 },
    { crs: "NFL", name: "Northfleet", lat: 51.44638, lng: 0.32409 },
    { crs: "ORE", name: "Ore", lat: 50.86686, lng: 0.59163 },
    { crs: "ORP", name: "Orpington", lat: 51.37346, lng: 0.08905 },
    { crs: "OTF", name: "Otford", lat: 51.31293, lng: 0.19718 },
    { crs: "PDW", name: "Paddock Wood", lat: 51.18245, lng: 0.38949 },
    { crs: "PHR", name: "Penshurst", lat: 51.19727, lng: 0.17318 },
    { crs: "PET", name: "Petts Wood", lat: 51.38863, lng: 0.07456 },
    { crs: "PEV", name: "Pevensey & Westham", lat: 50.8159, lng: 0.32529 },
    { crs: "PEB", name: "Pevensey Bay", lat: 50.81767, lng: 0.3432 },
    { crs: "PLC", name: "Pluckley", lat: 51.15649, lng: 0.74658 },
    { crs: "PLG", name: "Polegate", lat: 50.82113, lng: 0.24675 },
    { crs: "QBR", name: "Queenborough", lat: 51.41595, lng: 0.74977 },
    { crs: "RAI", name: "Rainham (Kent)", lat: 51.36657, lng: 0.6117 },
    { crs: "RAM", name: "Ramsgate", lat: 51.34108, lng: 1.40523 },
    { crs: "RBR", name: "Robertsbridge", lat: 50.98555, lng: 0.46868 },
    { crs: "RTR", name: "Rochester", lat: 51.38921, lng: 0.50729 },
    { crs: "RYE", name: "Rye", lat: 50.95263, lng: 0.73102 },
    { crs: "SDG", name: "Sandling", lat: 51.09021, lng: 1.066 },
    { crs: "SDW", name: "Sandwich", lat: 51.26997, lng: 1.34223 },
    { crs: "SEF", name: "Seaford", lat: 50.77292, lng: 0.09995 },
    { crs: "SEG", name: "Selling", lat: 51.27728, lng: 0.94115 },
    { crs: "SEV", name: "Sevenoaks", lat: 51.27641, lng: 0.18194 },
    { crs: "SSS", name: "Sheerness-On-Sea", lat: 51.44056, lng: 0.7584 },
    { crs: "SPH", name: "Shepherds Well", lat: 51.18834, lng: 1.22995 },
    { crs: "SEH", name: "Shoreham (Kent)", lat: 51.33212, lng: 0.18878 },
    { crs: "SRT", name: "Shortlands", lat: 51.4059, lng: 0.00217 },
    { crs: "SID", name: "Sidcup", lat: 51.43436, lng: 0.10334 },
    { crs: "SIT", name: "Sittingbourne", lat: 51.34208, lng: 0.73515 },
    { crs: "SGR", name: "Slade Green", lat: 51.46767, lng: 0.19031 },
    { crs: "SDA", name: "Snodland", lat: 51.33052, lng: 0.44886 },
    { crs: "SWO", name: "Snowdown", lat: 51.21489, lng: 1.21319 },
    { crs: "SOR", name: "Sole Street", lat: 51.38325, lng: 0.37817 },
    { crs: "SEE", name: "Southease", lat: 50.83128, lng: 0.03066 },
    { crs: "SLQ", name: "St Leonards Warrior Square", lat: 50.85594, lng: 0.56033 },
    { crs: "SMY", name: "St Mary Cray", lat: 51.39474, lng: 0.10572 },
    { crs: "SPU", name: "Staplehurst", lat: 51.17186, lng: 0.55061 },
    { crs: "SCG", name: "Stone Crossing", lat: 51.45142, lng: 0.26344 },
    { crs: "SOG", name: "Stonegate", lat: 51.02018, lng: 0.36402 },
    { crs: "SOO", name: "Strood", lat: 51.3966, lng: 0.50027 },
    { crs: "STU", name: "Sturry", lat: 51.30102, lng: 1.12164 },
    { crs: "SUP", name: "Sundridge Park", lat: 51.41396, lng: 0.02148 },
    { crs: "SWL", name: "Swale", lat: 51.38896, lng: 0.74685 },
    { crs: "SAY", name: "Swanley", lat: 51.39273, lng: 0.16755 },
    { crs: "SWM", name: "Swanscombe", lat: 51.44898, lng: 0.31158 },
    { crs: "TEY", name: "Teynham", lat: 51.3336, lng: 0.80705 },
    { crs: "THP", name: "Thanet Parkway", lat: 51.33084, lng: 1.36178 },
    { crs: "TOK", name: "Three Oaks", lat: 50.90096, lng: 0.61322 },
    { crs: "TON", name: "Tonbridge", lat: 51.19113, lng: 0.26971 },
    { crs: "TBW", name: "Tunbridge Wells", lat: 51.13012, lng: 0.26243 },
    { crs: "UCK", name: "Uckfield", lat: 50.96874, lng: 0.09663 },
    { crs: "WAD", name: "Wadhurst", lat: 51.07338, lng: 0.31248 },
    { crs: "WAM", name: "Walmer", lat: 51.20322, lng: 1.38255 },
    { crs: "WTR", name: "Wateringbury", lat: 51.24966, lng: 0.4223 },
    { crs: "WLI", name: "Welling", lat: 51.46497, lng: 0.10187 },
    { crs: "WMA", name: "West Malling", lat: 51.2921, lng: 0.41869 },
    { crs: "WLD", name: "West St Leonards", lat: 50.85321, lng: 0.53996 },
    { crs: "WHA", name: "Westenhanger", lat: 51.09492, lng: 1.0382 },
    { crs: "WGA", name: "Westgate-On-Sea", lat: 51.38139, lng: 1.3384 },
    { crs: "WHI", name: "Whitstable", lat: 51.35769, lng: 1.03436 },
    { crs: "WSE", name: "Winchelsea", lat: 50.93391, lng: 0.70252 },
    { crs: "WYE", name: "Wye", lat: 51.18546, lng: 0.92919 },
    { crs: "YAL", name: "Yalding", lat: 51.22666, lng: 0.41216 },
  ],
};

export function findStation(crs: string): RegionStation | undefined {
  for (const list of Object.values(REGION_STATIONS)) {
    const s = list.find((x) => x.crs === crs);
    if (s) return s;
  }
  return undefined;
}

/** A town and its stations (Canterbury → Canterbury East and Canterbury West). */
export interface Town {
  name: string;
  stations: RegionStation[];
  /** The middle of its stations: where to look for pubs. */
  lat: number;
  lng: number;
}

/** "Canterbury West" → "Canterbury", "Dover Priory" → "Dover", "Appledore (Kent)" → "Appledore". */
export function townName(stationName: string): string {
  const cut = stationName
    .replace(/\s*\(Kent\)$/i, "")
    .replace(/\s+(International|Central|East|West|Priory|Warrior Square|Barracks|Junction|Kent)$/i, "")
    .trim();
  return cut.length > 2 ? cut : stationName;
}

export function townsOf(stations: RegionStation[]): Town[] {
  const by = new Map<string, RegionStation[]>();
  for (const s of stations) {
    const t = townName(s.name);
    by.set(t, [...(by.get(t) ?? []), s]);
  }
  return [...by.entries()]
    .map(([name, list]) => ({
      name,
      stations: list,
      lat: list.reduce((a, s) => a + s.lat, 0) / list.length,
      lng: list.reduce((a, s) => a + s.lng, 0) / list.length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
