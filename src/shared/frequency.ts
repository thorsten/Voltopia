import { BALANCE } from './constants.ts';
import { PlantType } from './types.ts';

/** H seconds a plant's spinning output contributes to its island's inertia (0 = none). */
export function plantInertiaSeconds(plant: PlantType): number {
  const h = BALANCE.frequency.inertiaSeconds;
  switch (plant) {
    case PlantType.BiogasPlant:
      return h.biogas;
    case PlantType.GeothermalPlant:
      return h.geothermal;
    case PlantType.RunOfRiver:
      return h.hydro;
    case PlantType.PumpedStorage:
      return h.pumped;
    case PlantType.TidalPlant:
      return h.tidal;
    default:
      return 0;
  }
}
