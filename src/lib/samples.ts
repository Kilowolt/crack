import type { SampleInspectionImage } from '../types/inspection';

export const SAMPLE_INSPECTION_IMAGES: SampleInspectionImage[] = [
  {
    id: 'bridge-pier-spalling',
    title: 'Concrete Bridge Pier',
    subtitle: 'Diagonal fracture and spalling with exposed reinforcement',
    structureHint: 'Reinforced concrete highway bridge pier',
    expectedScenario: 'Visible severe cracking & spalling',
    assetUrl: '/src/assets/images/sample_bridge_spalling_1796284655369.jpg',
    fileName: 'bridge_pier_spalling.jpg',
  },
  {
    id: 'masonry-corner-cracks',
    title: 'Masonry Building Corner',
    subtitle: 'Stair-step joint cracks with moisture staining',
    structureHint: 'Concrete masonry exterior building wall',
    expectedScenario: 'Moderate surface & moisture distress',
    assetUrl: '/src/assets/images/sample_facade_hairline_1796284656948.jpg',
    fileName: 'masonry_corner_cracks.jpg',
  },
  {
    id: 'intact-overpass-column',
    title: 'Intact Overpass Column',
    subtitle: 'Clean reinforced concrete column and retaining wall',
    structureHint: 'Reinforced concrete overpass column',
    expectedScenario: 'No significant visible cracks',
    assetUrl: '/src/assets/images/sample_intact_concrete_1796284657211.jpg',
    fileName: 'intact_overpass_column.jpg',
  },
  {
    id: 'lowlight-blurred-pier',
    title: 'Unclear Nighttime View',
    subtitle: 'Rain-obscured, motion-blurred low-light frame',
    structureHint: 'Highway overpass structure (nighttime)',
    expectedScenario: 'Insufficient clarity / inconclusive',
    assetUrl: '/src/assets/images/sample_unclear_lowlight_1796284656857.jpg',
    fileName: 'unclear_nighttime_pier.jpg',
  },
];
