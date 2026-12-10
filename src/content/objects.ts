import type { ObjectDef } from './types';

/** Starter furniture. `use` and `staff` tiles sit outside the blocking footprint so people can stand on them. */
const list: ObjectDef[] = [
  // Corridor items
  { id: 'reception_desk', name: 'Reception Desk', w: 2, h: 1, cost: 300, blocks: true, corridor: true, use: { dx: 0, dy: 1 }, staff: { dx: 0, dy: -1 }, mannedBy: 'receptionist', color: '#b0703c', height: 16, effect: 'Registers new patients. Needs a receptionist at the desk' },
  { id: 'bench', name: 'Bench', w: 1, h: 1, cost: 40, blocks: false, corridor: true, use: { dx: 0, dy: 0 }, color: '#7b8fa8', height: 8, effect: 'A seat for waiting patients: they lose patience more slowly sitting down' },
  { id: 'plant', name: 'Pot Plant', w: 1, h: 1, cost: 25, blocks: true, corridor: true, color: '#3f8f4a', height: 22, inRoom: true, decor: 1, effect: 'Cheers people waiting nearby; in a room it adds a little prestige' },

  // Seats shared by many rooms. They do not block: people sit on the tile itself and face `face` turned by the rotation.
  { id: 'office_chair', name: 'Office Chair', w: 1, h: 1, cost: 0, blocks: false, corridor: false, staff: { dx: 0, dy: 0 }, face: 1, color: '#3f5f7a', height: 18, effect: 'The doctor sits here to talk and write' },
  { id: 'patient_chair', name: 'Patient Chair', w: 1, h: 1, cost: 0, blocks: false, corridor: false, use: { dx: 0, dy: 0 }, face: 1, color: '#c08a4a', height: 14, effect: 'Where the patient sits' },
  { id: 'stool', name: 'Stool', w: 1, h: 1, cost: 0, blocks: false, corridor: false, use: { dx: 0, dy: 0 }, staff: { dx: 0, dy: 0 }, face: 1, color: '#b9b2a0', height: 12, effect: 'A seat for patient or staff' },

  // Consulting room
  { id: 'doctor_desk', name: 'Desk', w: 2, h: 1, cost: 0, blocks: true, corridor: false, color: '#9a6a3c', height: 14 },
  { id: 'filing_cabinet', name: 'Filing Cabinet', w: 1, h: 1, cost: 90, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#8d99a6', height: 26, effect: 'The doctor looks up patient files here. A second one saves walking' },

  // Dispensary
  { id: 'dispensing_counter', name: 'Dispensing Counter', w: 2, h: 1, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 1 }, staff: { dx: 1, dy: 1 }, color: '#d8e6dc', height: 16 },
  { id: 'medicine_shelf', name: 'Medicine Shelf', w: 1, h: 1, cost: 80, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#6fae8c', height: 30, effect: 'The nurse fetches medicines from here. A second shelf saves walking' },

  // Ward
  { id: 'ward_bed', name: 'Bed', w: 1, h: 2, cost: 220, blocks: false, corridor: false, use: { dx: 0, dy: 0 }, staff: { dx: 1, dy: 0 }, face: 1, color: '#f0f0f5', height: 10, effect: 'Each bed lets the ward keep one more patient' },
  { id: 'nurse_station', name: 'Nurse Station', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#c98aa6', height: 16 },

  // Staff lounge
  { id: 'sofa', name: 'Sofa', w: 1, h: 1, cost: 120, blocks: false, corridor: false, use: { dx: 0, dy: 0 }, face: 1, color: '#c0503c', height: 10, effect: 'Staff recover here. More sofas, more staff resting at once' },
  { id: 'coffee_table', name: 'Coffee Table', w: 1, h: 1, cost: 0, blocks: true, corridor: false, color: '#7a5230', height: 7 },

  // Restrooms
  { id: 'cubicle', name: 'Cubicle', w: 1, h: 1, cost: 90, blocks: false, corridor: false, use: { dx: 0, dy: 0 }, face: 1, color: '#e8eef2', height: 30, effect: 'Each cubicle lets one more patient in at a time' },
  { id: 'washbasin', name: 'Washbasin', w: 1, h: 1, cost: 70, blocks: true, corridor: false, use: { dx: 0, dy: 1 }, color: '#ffffff', height: 14, effect: 'Patients wash their hands here. A second basin shortens the queue' },

  // More corridor items. The drinks machine has a `use` tile but is a machine, so patients do not treat it as a bench.
  { id: 'drinks_machine', name: 'Drinks Machine', w: 1, h: 1, cost: 150, blocks: true, corridor: true, use: { dx: 0, dy: 1 }, machine: { uses: 120 }, replaceCost: 150, color: '#d0453c', height: 34, effect: 'Sells drinks to thirsty patients for $18 and earns its keep. Wears out with use' },
  { id: 'radiator', name: 'Radiator', w: 1, h: 1, cost: 60, upkeep: 12, blocks: true, corridor: true, color: '#e8e4da', height: 14, effect: 'Warms the corridor around it, and everyone in it. Costs $12 a month' },
  { id: 'litter_bin', name: 'Litter Bin', w: 1, h: 1, cost: 20, blocks: true, corridor: true, color: '#58606a', height: 14, effect: 'Catches most of the rubbish dropped within four tiles, so less ends up on the floor' },
  { id: 'fire_extinguisher', name: 'Fire Extinguisher', w: 1, h: 1, cost: 50, blocks: false, corridor: true, color: '#c8322d', height: 16, effect: 'Machines within seven tiles take less damage from tremors' },
  { id: 'magazine_rack', name: 'Magazine Rack', w: 1, h: 1, cost: 45, blocks: true, corridor: true, color: '#a9784a', height: 20, effect: 'Seated patients nearby lose patience more slowly' },
  { id: 'noticeboard', name: 'Noticeboard', w: 1, h: 1, cost: 35, blocks: false, corridor: true, color: '#b88a4e', height: 24, decor: 1, effect: 'Gives people waiting nearby something to read' },

  // Decoration. Each adds prestige inside a room; fish tanks and sculptures also cheer up corridors.
  { id: 'rug', name: 'Rug', w: 1, h: 1, cost: 40, blocks: false, corridor: false, inRoom: true, decor: 1, effect: 'Makes a room feel homely: a little prestige', color: '#a8556a', height: 2 },
  { id: 'floor_lamp', name: 'Floor Lamp', w: 1, h: 1, cost: 60, blocks: true, corridor: false, inRoom: true, decor: 1, effect: 'Soft light: a little prestige in a room', color: '#e8c872', height: 38 },
  { id: 'fish_tank', name: 'Fish Tank', w: 1, h: 1, cost: 180, blocks: true, corridor: true, inRoom: true, decor: 2, effect: 'Calms people waiting nearby; good prestige in a room', color: '#4fa3c7', height: 24 },
  { id: 'certificate_stand', name: 'Certificate Stand', w: 1, h: 1, cost: 120, blocks: true, corridor: false, inRoom: true, decor: 2, effect: 'Shows off qualifications: good prestige in a room', color: '#c9a84a', height: 30 },
  { id: 'sculpture', name: 'Sculpture', w: 1, h: 1, cost: 400, blocks: true, corridor: true, inRoom: true, decor: 3, effect: 'Impresses everyone nearby; the best prestige in a room', color: '#9fa4ad', height: 36 },

  // Examination room
  { id: 'exam_couch', name: 'Examination Couch', w: 2, h: 1, cost: 0, blocks: false, corridor: false, use: { dx: 0, dy: 0 }, staff: { dx: 0, dy: 1 }, face: 1, color: '#7fb3c9', height: 12 },
  { id: 'exam_trolley', name: 'Instrument Trolley', w: 1, h: 1, cost: 70, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#c5ccd3', height: 18, effect: 'Instruments the doctor fetches. A second trolley saves walking' },

  // Sample laboratory
  { id: 'lab_bench', name: 'Lab Bench', w: 2, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#8c8f99', height: 16 },
  { id: 'sample_analyser', machine: { uses: 80 }, replaceCost: 1500, name: 'Sample Analyser', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#6d6fa8', height: 24 },
  { id: 'specimen_fridge', name: 'Specimen Fridge', w: 1, h: 1, cost: 120, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#dde6ea', height: 34, effect: 'Samples are stored here. A second fridge saves walking' },

  // Scanning suite
  { id: 'scanner_ring', machine: { uses: 70 }, replaceCost: 3200, name: 'Scanner Ring', w: 2, h: 2, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 2 }, color: '#e4e8ec', height: 34 },
  { id: 'scan_console', name: 'Scan Console', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#4f6d86', height: 18 },
  { id: 'equipment_cart', name: 'Equipment Cart', w: 1, h: 1, cost: 60, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#9aa6b0', height: 16, effect: 'Kit the doctor fetches. A second cart saves walking' },

  // Psychiatry
  { id: 'analysis_couch', name: 'Analysis Couch', w: 2, h: 1, cost: 0, blocks: false, corridor: false, use: { dx: 0, dy: 0 }, face: 1, color: '#8d6e9f', height: 12 },
  { id: 'therapist_chair', name: 'Therapist Chair', w: 1, h: 1, cost: 0, blocks: false, corridor: false, staff: { dx: 0, dy: 0 }, face: 1, color: '#5a7a60', height: 16 },
  { id: 'tall_bookcase', name: 'Tall Bookcase', w: 1, h: 1, cost: 100, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#7a5a3a', height: 40, effect: 'Reference books for the therapist. A second one saves walking' },

  // Operating theatre
  { id: 'operating_table', machine: { uses: 60 }, replaceCost: 4500, name: 'Operating Table', w: 2, h: 2, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 2 }, staff: { dx: 1, dy: 2 }, color: '#cfe3de', height: 16 },
  { id: 'surgical_trolley', name: 'Surgical Trolley', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#b7c2c9', height: 18 },
  { id: 'scrub_sink', name: 'Scrub Sink', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#e9eff1', height: 16 },
  { id: 'theatre_lamp', name: 'Theatre Lamp', w: 1, h: 1, cost: 0, blocks: true, corridor: false, color: '#f4e9a8', height: 44 },

  // Shared clinic fittings
  { id: 'control_panel', name: 'Control Panel', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#4e5d73', height: 22 },
  { id: 'supply_crate', name: 'Supply Crate', w: 1, h: 1, cost: 40, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#a58b5e', height: 14, effect: 'Supplies the staff fetch. A second crate saves walking' },

  // Clinic contraptions
  { id: 'descaler_tank', machine: { uses: 90 }, replaceCost: 2400, name: 'Descaler Tank', w: 2, h: 2, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 2 }, staff: { dx: 1, dy: 2 }, color: '#7fc9c4', height: 36 },
  { id: 'oil_dispenser', machine: { uses: 90 }, replaceCost: 1800, name: 'Oil Dispenser', w: 2, h: 1, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 1 }, staff: { dx: 1, dy: 1 }, color: '#d9b84a', height: 30 },
  { id: 'warming_lamps', machine: { uses: 90 }, replaceCost: 2700, name: 'Warming Lamp Rig', w: 2, h: 1, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 1 }, staff: { dx: 1, dy: 1 }, color: '#e8894a', height: 40 },
  { id: 'towel_rail', name: 'Towel Rail', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#d8d0c4', height: 24 },
  { id: 'steam_press', machine: { uses: 90 }, replaceCost: 3200, name: 'Steam Press', w: 2, h: 2, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 2 }, staff: { dx: 1, dy: 2 }, color: '#b4bccd', height: 30 },
  { id: 'untangler_rack', machine: { uses: 90 }, replaceCost: 4000, name: 'Untangler Rack', w: 2, h: 2, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 2 }, staff: { dx: 1, dy: 2 }, color: '#d4647e', height: 34 },
  { id: 'cable_drum', name: 'Cable Drum', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#e0a23c', height: 14 },
  { id: 'resonance_dome', machine: { uses: 90 }, replaceCost: 5400, name: 'Resonance Dome', w: 2, h: 2, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 2 }, staff: { dx: 1, dy: 2 }, color: '#8aa4de', height: 40 },
  { id: 'tuning_rack', name: 'Tuning Fork Rack', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#c6c9d2', height: 28 },
  { id: 'tumble_drum', machine: { uses: 90 }, replaceCost: 6200, name: 'Tumble Drum', w: 2, h: 2, cost: 0, blocks: true, corridor: false, use: { dx: 0, dy: 2 }, staff: { dx: 1, dy: 2 }, color: '#8fcf72', height: 34 },
  { id: 'lint_trap', name: 'Lint Trap', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#b9b4a8', height: 18 },

  // Research laboratory
  { id: 'research_bench', name: 'Research Bench', w: 2, h: 1, cost: 150, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#7b7fb8', height: 16, effect: 'A third bench gives the researcher somewhere to go next' },
  { id: 'whiteboard', name: 'Whiteboard', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#f4f4f0', height: 34 },

  // Training room
  { id: 'lecture_board', name: 'Lecture Board', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#3f5f4a', height: 36 },
  { id: 'training_desk', name: 'Training Desk', w: 1, h: 1, cost: 90, blocks: true, corridor: false, use: { dx: 0, dy: 1 }, color: '#c49a5c', height: 14, effect: 'Each desk seats one more student' },
  { id: 'skeleton_model', name: 'Anatomy Model', w: 1, h: 1, cost: 0, blocks: true, corridor: false, staff: { dx: 0, dy: 1 }, color: '#ece6d6', height: 38 },
];

export const OBJECT_DEFS: Record<string, ObjectDef> = Object.fromEntries(list.map((o) => [o.id, o]));
