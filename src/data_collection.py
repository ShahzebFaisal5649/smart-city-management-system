# src/data_collection.py
# Day 1: Data Collection Pipeline for Lahore Smart City

import pandas as pd
import numpy as np
import requests
import json
import os
from datetime import datetime, timedelta
from typing import Dict, Optional, Tuple
import warnings
warnings.filterwarnings('ignore')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

class LahoreDataCollector:
    """Data collection pipeline for Lahore Smart City Management"""
    
    def __init__(self, weather_api_key: Optional[str] = None):
        self.weather_api_key = weather_api_key
        self.lahore_coords = {"lat": 31.5497, "lon": 74.3436}
        self.data_sources = {
            "traffic_vehicles": "data/processed/motor-vehicles-registered-by-type-division-and-district-the-punjab-uptil-2021.csv",
            "traffic_accidents": "data/processed/accidents-district-wise-punjab.xlsx", 
            "healthcare": "data/processed/number-of-hospitals-dispensaries-maternity-rural-health-centre-and-number-of-beds-in-pakistan-2.csv",
            "traffic_annual": "data/processed/traffic-accidents-annual.xlsx"
        }
        self.data_sources = {k: os.path.join(ROOT, v) for k, v in self.data_sources.items()}
        self.collected_data = {}
        self.issues = []
    
    def collect_traffic_data(self) -> Dict:
        """Collect traffic data from vehicle registration and accidents"""
        traffic_data = {}
        
        # Vehicle registration data
        try:
            df_vehicles = pd.read_csv(self.data_sources["traffic_vehicles"])
            df_vehicles.columns = df_vehicles.columns.str.strip()
            
            lahore_vehicles = df_vehicles[
                # exact match: "Lahore Divn." already includes the district and would double count
                df_vehicles['Division/ District'].str.strip().str.lower() == 'lahore'
            ].copy()
            
            # Clean numeric columns
            numeric_cols = [col for col in lahore_vehicles.columns if col != 'Division/ District']
            for col in numeric_cols:
                lahore_vehicles[col] = (lahore_vehicles[col].astype(str)
                                      .str.replace(',', '')
                                      .str.replace('nan', '0'))
                lahore_vehicles[col] = pd.to_numeric(lahore_vehicles[col], errors='coerce').fillna(0)
            
            traffic_data['vehicles'] = lahore_vehicles
            
        except Exception as e:
            print(f"Error collecting vehicle data: {e}")
            traffic_data['vehicles'] = None
        
        # Accident data  
        try:
            df_accidents = pd.read_excel(self.data_sources["traffic_accidents"], sheet_name=0)
            df_accidents.columns = df_accidents.columns.str.strip()
            
            lahore_accidents = df_accidents[
                df_accidents['DISTRICT'].str.contains('Lahore', case=False, na=False)
            ].copy()
            
            lahore_accidents['NO OF CASES'] = pd.to_numeric(lahore_accidents['NO OF CASES'], errors='coerce')
            lahore_accidents['YEAR'] = pd.to_numeric(lahore_accidents['YEAR'], errors='coerce')
            
            traffic_data['accidents'] = lahore_accidents
            
        except Exception as e:
            print(f"Error collecting accident data: {e}")
            traffic_data['accidents'] = None
        
        self.collected_data['traffic'] = traffic_data
        return traffic_data
    
    def collect_weather_data(self) -> Optional[Dict]:
        """Collect weather data from OpenWeatherMap API"""
        if not self.weather_api_key:
            print("OPENWEATHER_API_KEY is not set, skipping live weather")
            return None
        try:
            url = f"http://api.openweathermap.org/data/2.5/weather"
            params = {
                'lat': self.lahore_coords['lat'],
                'lon': self.lahore_coords['lon'], 
                'appid': self.weather_api_key,
                'units': 'metric'
            }
            
            response = requests.get(url, params=params, timeout=10)
            response.raise_for_status()
            
            weather_data = response.json()
            
            # Try air quality
            try:
                air_url = f"http://api.openweathermap.org/data/2.5/air_pollution"
                air_response = requests.get(air_url, params=params, timeout=10)
                air_response.raise_for_status()
                air_data = air_response.json()
                weather_data['air_quality'] = air_data
            except:
                weather_data['air_quality'] = None
            
            self.collected_data['weather'] = weather_data
            return weather_data
            
        except Exception as e:
            # the request URL carries the key, so only the error type is printed
            print(f"Error collecting weather data: {type(e).__name__}")
            self.collected_data['weather'] = None
            return None
    
    def collect_healthcare_data(self) -> Optional[pd.DataFrame]:
        """Collect healthcare infrastructure data"""
        try:
            df = pd.read_csv(self.data_sources["healthcare"])
            
            # Clean numeric columns
            for col in df.columns:
                if col != 'Year':
                    text = df[col].astype(str).str.strip()
                    # a value such as "118,17" is a typo: report it instead of silently reading 11817
                    ok = text.str.fullmatch(r'\d{1,3}(,\d{3})*|\d+')
                    for year, value in zip(df.loc[~ok, 'Year'], text[~ok]):
                        self.issues.append(f"Healthcare {year} {col.strip()}: malformed value '{value}' ignored")
                    df[col] = pd.to_numeric(text.where(ok).str.replace(',', ''), errors='coerce')
            
            self.collected_data['healthcare'] = df
            return df
            
        except Exception as e:
            print(f"Error collecting healthcare data: {e}")
            self.collected_data['healthcare'] = None
            return None
    
    def run_collection_pipeline(self) -> Dict:
        """Execute complete data collection pipeline"""
        collection_results = {
            'traffic': self.collect_traffic_data(),
            'weather': self.collect_weather_data(), 
            'healthcare': self.collect_healthcare_data(),
            'collection_timestamp': datetime.now().isoformat(),
            'status': {}
        }
        
        # Status tracking
        for key, data in collection_results.items():
            if key not in ['collection_timestamp', 'status']:
                if data is not None:
                    if key == 'traffic':
                        collection_results['status'][key] = {
                            'vehicles': data.get('vehicles') is not None,
                            'accidents': data.get('accidents') is not None
                        }
                    else:
                        collection_results['status'][key] = True
                else:
                    collection_results['status'][key] = False
        
        return collection_results