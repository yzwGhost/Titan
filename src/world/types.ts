export interface GlowSpec {
  x: number;
  y: number;
  z: number;
  color: 'warm' | 'blue' | 'amber' | 'red' | 'white';
  size: number;
}

export interface BeaconSpec {
  x: number;
  y: number;
  z: number;
  group: 'aviation' | 'amber' | 'hazard' | 'core';
}

export interface SteamSpec {
  x: number;
  y: number;
  z: number;
  spread: number;
  rise: number;
  rate: number;
}

export interface SparkSpec {
  x: number;
  y: number;
  z: number;
  period: number;
  phase: number;
  burst: number;
}
