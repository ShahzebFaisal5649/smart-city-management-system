"""Builds web/data.json for the dashboard from the files in data/processed and the pipeline code."""
import json
import sys
from datetime import datetime
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).parent
sys.path.append(str(ROOT / "src"))
from synthetic_generators import LahoreSyntheticGenerator  # noqa: E402

DATA = ROOT / "data" / "processed"
# approximate district headquarters (lat, lon), for placing columns on the map only
PLACES = {
    "Bahawalpur": (29.40, 71.68), "Bahawalnagar": (29.99, 73.25), "Rahim Yar Khan": (28.42, 70.30),
    "Dera Ghazi Khan": (30.05, 70.63), "Layyah": (30.96, 70.94), "Muzaffargarh": (30.07, 71.19),
    "Rajanpur": (29.10, 70.33), "Faisalabad": (31.42, 73.09), "Chiniot": (31.72, 72.98), "Jhang": (31.27, 72.32),
    "Toba Tek Singh": (30.97, 72.48), "Gujranwala": (32.16, 74.19), "Gujrat": (32.57, 74.08),
    "Hafizabad": (32.07, 73.69), "Mandi Bahauddin": (32.58, 73.49), "Narowal": (32.10, 74.87),
    "Sialkot": (32.49, 74.53), "Lahore": (31.55, 74.34), "Kasur": (31.12, 74.45), "Nankana Sahib": (31.45, 73.71),
    "Sheikhupura": (31.71, 73.98), "Multan": (30.20, 71.47), "Khanewal": (30.30, 71.93), "Lodhran": (29.54, 71.63),
    "Vehari": (30.04, 72.35), "Rawalpindi": (33.60, 73.05), "Attock": (33.77, 72.36), "Chakwal": (32.93, 72.86),
    "Jhelum": (32.93, 73.73), "Sahiwal": (30.66, 73.11), "Okara": (30.81, 73.46), "Pakpattan": (30.34, 73.39),
    "Sargodha": (32.08, 72.67), "Bhakkar": (31.63, 71.07), "Khushab": (32.30, 72.35), "Mianwali": (32.58, 71.54),
}
ALIASES = {"R.Y.Khan": "Rahim Yar Khan", "R.Y. Khan": "Rahim Yar Khan", "D.G.Khan": "Dera Ghazi Khan",
           "Chioniot": "Chiniot", "T.T.Singh": "Toba Tek Singh", "M. B.Din": "Mandi Bahauddin",
           "Mandi Baha-ud-Dir": "Mandi Bahauddin"}


def clean_name(value):
    value = str(value).strip()
    return ALIASES.get(value, value)


def number(value):
    return int(str(value).replace(",", ""))


def main():
    vehicles = pd.read_csv(DATA / "motor-vehicles-registered-by-type-division-and-district-the-punjab-uptil-2021.csv",
                           encoding="utf-8-sig")
    vehicles.columns = [c.strip() for c in vehicles.columns]
    kinds = ["Motor Cycles and Scoo- ters", "Motor Cars, Jeeps and Station Wagons", "Auto Rick- shaws", "Tractors",
             "Pick- ups/ Deli- very Vans", "Mini Buses/ Buses/ Flying/ Luxury Coaches", "Trucks", "Taxis", "Other Vehicles"]
    labels = ["Motorcycles", "Cars and jeeps", "Auto rickshaws", "Tractors", "Pick-ups and vans", "Buses",
              "Trucks", "Taxis", "Other"]

    accidents = pd.read_excel(DATA / "accidents-district-wise-punjab.xlsx")
    accidents.columns = accidents.columns.str.strip()
    accidents["DISTRICT"] = accidents["DISTRICT"].map(clean_name)
    accidents["measure"] = accidents["ACCIDENT/CAUSALITIES"].str.strip()

    districts = []
    for _, row in vehicles.iterrows():
        name = clean_name(row.iloc[0])
        if name not in PLACES:          # province and division subtotals
            continue
        by_year = {}
        for year, group in accidents[accidents.DISTRICT == name].groupby("YEAR"):
            values = dict(zip(group.measure, pd.to_numeric(group["NO OF CASES"], errors="coerce")))
            by_year[int(year)] = {k: int(values[src]) for k, src in
                                  (("accidents", "TOTAL ACCIDENTS"), ("killed", "KILLED"), ("injured", "INJURED"))
                                  if pd.notna(values.get(src))}
        districts.append({"name": name, "lat": PLACES[name][0], "lon": PLACES[name][1],
                          "vehicles": number(row["Total"]), "kinds": [number(row[k]) for k in kinds], "years": by_year})

    health = pd.read_csv(DATA / "number-of-hospitals-dispensaries-maternity-rural-health-centre-and-number-of-beds-in-pakistan-2.csv")
    health.columns = [c.strip() for c in health.columns]
    healthcare = []
    for _, row in health.iterrows():
        entry = {"year": int(row["Year"])}
        for key, column in (("hospitals", "Hospitals"), ("dispensaries", "Dispensaries"), ("beds", "Total Beds")):
            text = str(row[column]).strip()
            well_formed = pd.Series([text]).str.fullmatch(r"\d{1,3}(,\d{3})*|\d+")[0]
            entry[key] = number(text) if well_formed else None
        healthcare.append(entry)

    generator = LahoreSyntheticGenerator(end_date=datetime(2025, 6, 29, 19, 0))
    lahore_vehicles = next(d for d in districts if d["name"] == "Lahore")["vehicles"]
    energy = generator.generate_energy_data(lahore_vehicles)
    calls = generator.generate_emergency_data(vehicle_count=lahore_vehicles)
    weather = json.loads(next(DATA.glob("weather_data_*.json")).read_text(encoding="utf-8"))

    out = {
        "kinds": labels, "districts": districts, "healthcare": healthcare,
        "synthetic": {
            "energy_by_hour": [round(v) for v in energy.groupby(energy.timestamp.dt.hour)["total_consumption_mw"].mean()],
            "requests": len(calls),
            "by_type": [[k, int(v)] for k, v in calls.service_type.value_counts().items()],
        },
        "weather": {
            "recorded": datetime.fromtimestamp(weather["dt"]).strftime("%d %B %Y"),
            "temp": weather["main"]["temp"], "humidity": weather["main"]["humidity"],
            "wind": weather["wind"]["speed"], "sky": weather["weather"][0]["description"],
            "aqi": ((weather.get("air_quality") or {}).get("list") or [{}])[0].get("main", {}).get("aqi"),
        },
    }
    (ROOT / "web" / "data.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    lahore = next(d for d in districts if d["name"] == "Lahore")
    print(len(districts), "districts;", "Lahore", lahore["vehicles"], lahore["years"])


if __name__ == "__main__":
    main()
