declare const require: any;
declare const module: any;
declare const process: any;

const { readFileSync } = require("fs");
const path = require("path");

type SlotType = "theory" | "lab";

interface RawTimeSlot {
  id: string;
  start?: string;
  end?: string;
  slot?: number;
}

interface RawRoomInfo {
  count?: number;
  rooms?: string[];
}

interface RawInput {
  timeSlots?: {
    theory?: RawTimeSlot[];
    lab?: RawTimeSlot[];
  };
  weekDays?: string[];
  rooms?: {
    theory?: RawRoomInfo;
    lab?: RawRoomInfo;
  };
  coursesToSchedule?: unknown;
  labCourseSections?: Record<
    string,
    { courseCode: string; labSections: number }
  >;
}

interface Slot {
  id: string;
  type: SlotType;
  day: string;
  dayIndex: number;
  slotId: string;
  roomId: string;
  start?: string;
  end?: string;
  slotOrder: number;
}

interface ClassDemand {
  id: string;
  type: SlotType;
  batchId: string;
  courseCode: string;
  label: string;
  sectionId?: string; // To group theory classes by section
  sessionNumber?: number; // 1 or 2 for theory sessions
}

interface TheoryAssignment extends ClassDemand {
  slot: Slot;
}

interface LabAssignment extends ClassDemand {
  slot: Slot;
}

interface NormalizedInput {
  weekDays: string[];
  theorySlots: Slot[];
  labSlots: Slot[];
  theoryClasses: ClassDemand[];
  labClasses: ClassDemand[];
}

interface ScheduleResult {
  theoryAssignments: TheoryAssignment[];
  labAssignments: LabAssignment[];
  totalAssigned: number;
  unassignedTheory: ClassDemand[];
  unassignedLab: ClassDemand[];
}

interface SearchState {
  usedTheorySlots: boolean[];
  theoryAssignments: TheoryAssignment[];
  batchDayUsage: Map<string, Map<number, number>>;
  sectionSchedule: Map<string, Set<number>>; // Track which days each section is scheduled on
}

const DEFAULT_INPUT_FILE = "input.json";
let DEBUG_MODE = false;

function debug(...args: any[]): void {
  if (DEBUG_MODE) {
    console.log("[DEBUG]", ...args);
  }
}

function loadInput(inputPath: string): RawInput {
  const resolved = path.isAbsolute(inputPath)
    ? inputPath
    : path.join(process.cwd(), inputPath);
  const rawContent = readFileSync(resolved, "utf8");
  debug("Loading input from:", resolved);
  return JSON.parse(rawContent) as RawInput;
}

function ensureArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function buildSlots(
  type: SlotType,
  rawSlots: RawTimeSlot[] | undefined,
  roomInfo: RawRoomInfo | undefined,
  weekDays: string[],
  dayIndexMap: Map<string, number>
): Slot[] {
  const slots = ensureArray<RawTimeSlot>(rawSlots);
  if (!slots.length || !weekDays.length) {
    return [];
  }
  const explicitRooms = ensureArray<string>(roomInfo?.rooms);
  const fallbackCount = roomInfo?.count ?? explicitRooms.length;
  const rooms = explicitRooms.length
    ? explicitRooms
    : Array.from(
        { length: Math.max(0, fallbackCount) },
        (_, idx) =>
          `${type === "theory" ? "TR" : "LR"}${String(idx + 1).padStart(
            2,
            "0"
          )}`
      );
  const result: Slot[] = [];
  for (const day of weekDays) {
    const dayIndex = dayIndexMap.get(day);
    if (dayIndex === undefined) {
      continue;
    }
    for (const slot of slots) {
      const slotOrder = slot.slot ?? 0;
      const slotId = slot.id ?? `${type.toUpperCase()}_${slotOrder}`;
      for (const room of rooms) {
        result.push({
          id: `${type}-${day}-${slotId}-${room}`,
          type,
          day,
          dayIndex,
          slotId,
          roomId: room,
          start: slot.start,
          end: slot.end,
          slotOrder,
        });
      }
    }
  }
  return result;
}

function inferBatch(sectionId: unknown, fallback: string): string {
  if (typeof sectionId !== "string" || !sectionId.length) {
    return fallback;
  }
  const match = sectionId.match(/^(\d{3})/);
  return match ? match[1] : fallback;
}

function normalizeObjectCourses(
  courses: Record<string, Record<string, unknown> & { courseCode: string }>,
  type: SlotType,
  countKey: "sections" | "labSections" = "sections"
): ClassDemand[] {
  const result: ClassDemand[] = [];
  for (const [batchId, definition] of Object.entries(courses)) {
    const rawCount = definition[countKey];
    const sections = Math.max(0, typeof rawCount === "number" ? rawCount : 0);
    for (let idx = 0; idx < sections; idx += 1) {
      const suffix = String(idx + 1).padStart(2, "0");
      const sectionId = `${definition.courseCode}-${batchId}-${suffix}`;

      if (type === "theory") {
        // Each theory section needs 2 sessions (on 2 different days)
        for (let session = 1; session <= 2; session += 1) {
          result.push({
            id: `${sectionId}-session${session}`,
            type,
            batchId,
            courseCode: definition.courseCode,
            label: `${
              definition.courseCode
            } ${batchId} ${type.toUpperCase()} ${suffix} (Session ${session})`,
            sectionId,
            sessionNumber: session,
          });
        }
      } else {
        // Lab sections need only 1 session
        result.push({
          id: `${sectionId}-lab`,
          type,
          batchId,
          courseCode: definition.courseCode,
          label: `${
            definition.courseCode
          } ${batchId} ${type.toUpperCase()} ${suffix}`,
          sectionId,
        });
      }
    }
  }
  return result;
}

function normalizeArrayCourses(rawCourses: unknown): {
  theory: ClassDemand[];
  lab: ClassDemand[];
} {
  const theory: ClassDemand[] = [];
  const lab: ClassDemand[] = [];
  const courses = ensureArray<{
    courseCode?: string;
    type?: string;
    batch?: string;
    sections?: { sectionId?: string; sessionsPerWeek?: number }[];
  }>(rawCourses);
  for (const course of courses) {
    const courseType = (course.type ?? "theory").toLowerCase();
    const target = courseType === "lab" ? lab : theory;
    const courseCode = course.courseCode ?? "UNKNOWN";
    const sections = ensureArray<{
      sectionId?: string;
      sessionsPerWeek?: number;
    }>(course.sections);
    for (const section of sections) {
      const batchId = course.batch ?? inferBatch(section.sectionId, "UNKNOWN");
      const sectionId = section.sectionId ?? "SEC";
      const fullSectionId = `${courseCode}-${sectionId}`;

      if (courseType === "theory") {
        // Theory sections need exactly 2 sessions per week
        const sessions = 2;
        for (let sessionNum = 1; sessionNum <= sessions; sessionNum += 1) {
          theory.push({
            id: `${fullSectionId}-session${sessionNum}`,
            type: "theory",
            batchId,
            courseCode,
            label: `${courseCode} ${sectionId} (Session ${sessionNum})`,
            sectionId: fullSectionId,
            sessionNumber: sessionNum,
          });
        }
      } else {
        // Lab sections need exactly 1 session per week
        lab.push({
          id: `${fullSectionId}-lab`,
          type: "lab",
          batchId,
          courseCode,
          label: `${courseCode} ${sectionId} Lab`,
          sectionId: fullSectionId,
        });
      }
    }
  }
  return { theory, lab };
}

function normalizeInput(raw: RawInput): NormalizedInput {
  debug("\n=== CHECKPOINT: Normalizing Input ===");
  const weekDays = ensureArray<string>(raw.weekDays);
  if (!weekDays.length) {
    throw new Error("weekDays must be a non-empty array");
  }
  debug("Week days:", weekDays);
  const dayIndexMap = new Map<string, number>();
  weekDays.forEach((day, index) => dayIndexMap.set(day, index));

  const theorySlots = buildSlots(
    "theory",
    raw.timeSlots?.theory,
    raw.rooms?.theory,
    weekDays,
    dayIndexMap
  );
  const labSlots = buildSlots(
    "lab",
    raw.timeSlots?.lab,
    raw.rooms?.lab,
    weekDays,
    dayIndexMap
  );

  let theoryClasses: ClassDemand[] = [];
  let labClasses: ClassDemand[] = [];

  if (Array.isArray(raw.coursesToSchedule)) {
    const normalized = normalizeArrayCourses(raw.coursesToSchedule);
    theoryClasses = normalized.theory;
    labClasses = normalized.lab;
  } else if (
    raw.coursesToSchedule &&
    typeof raw.coursesToSchedule === "object"
  ) {
    theoryClasses = normalizeObjectCourses(
      raw.coursesToSchedule as Record<
        string,
        Record<string, unknown> & { courseCode: string }
      >,
      "theory",
      "sections"
    );
  }

  if (raw.labCourseSections && typeof raw.labCourseSections === "object") {
    const labDemands = normalizeObjectCourses(
      raw.labCourseSections as Record<
        string,
        Record<string, unknown> & { courseCode: string }
      >,
      "lab",
      "labSections"
    );
    labClasses = labClasses.length ? labClasses.concat(labDemands) : labDemands;
  }

  debug(`Theory slots created: ${theorySlots.length}`);
  debug(`Lab slots created: ${labSlots.length}`);
  debug(`Theory classes to schedule: ${theoryClasses.length}`);
  debug(`Lab classes to schedule: ${labClasses.length}`);

  return { weekDays, theorySlots, labSlots, theoryClasses, labClasses };
}

function canUseDay(
  batchId: string,
  dayIndex: number,
  usage: Map<string, Map<number, number>>
): boolean {
  const dayMap = usage.get(batchId);
  if (!dayMap) {
    return true; // No days used yet, any day is fine
  }

  // Check if any already used day is consecutive to this day
  for (const existingDay of dayMap.keys()) {
    if (Math.abs(existingDay - dayIndex) === 1) {
      return false; // Consecutive day found
    }
  }

  // If we reach here, no consecutive days, so it's allowed
  // (whether it's a new day or reusing an existing day)
  return true;
}

function canScheduleSection(
  sectionId: string,
  dayIndex: number,
  sectionSchedule: Map<string, Set<number>>
): boolean {
  const scheduledDays = sectionSchedule.get(sectionId);
  if (!scheduledDays || scheduledDays.size === 0) {
    return true; // First session of this section
  }

  // A section cannot have multiple sessions on the same day
  if (scheduledDays.has(dayIndex)) {
    return false; // Already has a session on this day
  }

  // Check if any already scheduled day is consecutive to this day
  for (const existingDay of scheduledDays) {
    if (Math.abs(existingDay - dayIndex) === 1) {
      return false; // Would be consecutive
    }
  }
  return true;
}

function addSectionDay(
  sectionId: string,
  dayIndex: number,
  sectionSchedule: Map<string, Set<number>>
): void {
  let days = sectionSchedule.get(sectionId);
  if (!days) {
    days = new Set<number>();
    sectionSchedule.set(sectionId, days);
  }
  days.add(dayIndex);
}

function removeSectionDay(
  sectionId: string,
  dayIndex: number,
  sectionSchedule: Map<string, Set<number>>
): void {
  const days = sectionSchedule.get(sectionId);
  if (!days) {
    return;
  }
  days.delete(dayIndex);
  if (days.size === 0) {
    sectionSchedule.delete(sectionId);
  }
}

function addDayUsage(
  batchId: string,
  dayIndex: number,
  usage: Map<string, Map<number, number>>
): void {
  let dayMap = usage.get(batchId);
  if (!dayMap) {
    dayMap = new Map<number, number>();
    usage.set(batchId, dayMap);
  }
  const current = dayMap.get(dayIndex) ?? 0;
  dayMap.set(dayIndex, current + 1);
}

function removeDayUsage(
  batchId: string,
  dayIndex: number,
  usage: Map<string, Map<number, number>>
): void {
  const dayMap = usage.get(batchId);
  if (!dayMap) {
    return;
  }
  const current = dayMap.get(dayIndex) ?? 0;
  if (current <= 1) {
    dayMap.delete(dayIndex);
  } else {
    dayMap.set(dayIndex, current - 1);
  }
  if (dayMap.size === 0) {
    usage.delete(batchId);
  }
}

function buildBatchDayAvailability(
  usage: Map<string, Map<number, number>>
): Map<string, Set<number>> {
  const availability = new Map<string, Set<number>>();
  for (const [batchId, dayMap] of usage.entries()) {
    availability.set(batchId, new Set(dayMap.keys()));
  }
  return availability;
}

function allocateLabs(
  labClasses: ClassDemand[],
  labSlots: Slot[],
  availability: Map<string, Set<number>>
): { assignments: LabAssignment[]; unassigned: ClassDemand[] } {
  if (!labClasses.length || !labSlots.length) {
    return { assignments: [], unassigned: [...labClasses] };
  }
  const edges: number[][] = labClasses.map(() => []);
  labClasses.forEach((labClass, classIdx) => {
    const allowedDays = availability.get(labClass.batchId);
    if (!allowedDays || allowedDays.size === 0) {
      return;
    }
    labSlots.forEach((slot, slotIdx) => {
      if (allowedDays.has(slot.dayIndex)) {
        edges[classIdx].push(slotIdx);
      }
    });
  });

  const matchToClass = new Array<number>(labSlots.length).fill(-1);

  const tryMatch = (classIdx: number, visited: boolean[]): boolean => {
    for (const slotIdx of edges[classIdx]) {
      if (visited[slotIdx]) {
        continue;
      }
      visited[slotIdx] = true;
      if (
        matchToClass[slotIdx] === -1 ||
        tryMatch(matchToClass[slotIdx], visited)
      ) {
        matchToClass[slotIdx] = classIdx;
        return true;
      }
    }
    return false;
  };

  for (let classIdx = 0; classIdx < labClasses.length; classIdx += 1) {
    const visited = new Array<boolean>(labSlots.length).fill(false);
    tryMatch(classIdx, visited);
  }

  const assignments: LabAssignment[] = [];
  const assignedClasses = new Set<number>();
  matchToClass.forEach((classIdx, slotIdx) => {
    if (classIdx !== -1) {
      assignedClasses.add(classIdx);
      assignments.push({
        ...labClasses[classIdx],
        slot: labSlots[slotIdx],
      });
    }
  });

  const unassigned: ClassDemand[] = [];
  labClasses.forEach((labClass, idx) => {
    if (!assignedClasses.has(idx)) {
      unassigned.push(labClass);
    }
  });

  return { assignments, unassigned };
}

function findMaxSchedule(input: NormalizedInput): ScheduleResult {
  debug("\n=== CHECKPOINT: Starting Schedule Search ===");
  const state: SearchState = {
    usedTheorySlots: new Array<boolean>(input.theorySlots.length).fill(false),
    theoryAssignments: [],
    batchDayUsage: new Map(),
    sectionSchedule: new Map(),
  };

  const best: ScheduleResult = {
    theoryAssignments: [],
    labAssignments: [],
    totalAssigned: 0,
    unassignedTheory: [...input.theoryClasses],
    unassignedLab: [...input.labClasses],
  };

  // Calculate lab demand per batch for better sorting
  const labDemandPerBatch = new Map<string, number>();
  for (const labClass of input.labClasses) {
    const current = labDemandPerBatch.get(labClass.batchId) ?? 0;
    labDemandPerBatch.set(labClass.batchId, current + 1);
  }

  const theoryClasses = [...input.theoryClasses];
  theoryClasses.sort((a, b) => {
    // First, sort by lab demand (descending) - batches with more labs should be scheduled first
    const labDemandA = labDemandPerBatch.get(a.batchId) ?? 0;
    const labDemandB = labDemandPerBatch.get(b.batchId) ?? 0;
    if (labDemandA !== labDemandB) {
      return labDemandB - labDemandA; // Higher lab demand first
    }

    // Then by batch ID
    if (a.batchId !== b.batchId) {
      return a.batchId.localeCompare(b.batchId);
    }

    // Then by section ID
    if (a.sectionId !== b.sectionId) {
      return (a.sectionId ?? "").localeCompare(b.sectionId ?? "");
    }

    // Finally by session number
    return (a.sessionNumber ?? 0) - (b.sessionNumber ?? 0);
  });

  debug("Sorted theory classes:");
  if (DEBUG_MODE) {
    theoryClasses.slice(0, 5).forEach((tc) => {
      debug(`  - ${tc.label} (${tc.sectionId}, Session ${tc.sessionNumber})`);
    });
    if (theoryClasses.length > 5) {
      debug(`  ... and ${theoryClasses.length - 5} more`);
    }
  }

  let iterationCount = 0;
  const dfs = (index: number): void => {
    iterationCount++;

    // Show iteration count and current path more frequently
    if (DEBUG_MODE && iterationCount % 100 === 0) {
      const currentPath = state.theoryAssignments
        .slice(-5)
        .map((a) => `${a.label}@${a.slot.day}`)
        .join(" → ");
      debug(
        `\n[Iteration ${iterationCount}] Depth: ${index}/${theoryClasses.length}, Assigned: ${state.theoryAssignments.length}, Best: ${best.totalAssigned}`
      );
      debug(`Current path (last 5): ${currentPath || "(empty)"}`);
    }

    const remainingTheory = theoryClasses.length - index;
    const optimisticTotal =
      state.theoryAssignments.length +
      remainingTheory +
      input.labClasses.length;
    if (optimisticTotal <= best.totalAssigned) {
      if (DEBUG_MODE && index < 5) {
        debug(
          `  Pruning: optimistic total ${optimisticTotal} <= best ${best.totalAssigned}`
        );
      }
      return;
    }

    if (index === theoryClasses.length) {
      debug(`\n=== CHECKPOINT: All theory classes processed ===`);
      debug(`Theory assignments: ${state.theoryAssignments.length}`);
      const availability = buildBatchDayAvailability(state.batchDayUsage);
      debug(
        `Batch day availability:`,
        Array.from(availability.entries())
          .map(([batch, days]) => `${batch}: [${Array.from(days).join(", ")}]`)
          .join(", ")
      );

      const labSchedule = allocateLabs(
        input.labClasses,
        input.labSlots,
        availability
      );
      const total =
        state.theoryAssignments.length + labSchedule.assignments.length;
      debug(
        `Lab assignments: ${labSchedule.assignments.length}/${input.labClasses.length}`
      );
      debug(`Total: ${total}, Previous best: ${best.totalAssigned}`);

      if (total > best.totalAssigned) {
        debug(`✓ New best solution found: ${total}`);
        best.totalAssigned = total;
        best.theoryAssignments = state.theoryAssignments.map((assignment) => ({
          ...assignment,
          slot: { ...assignment.slot },
        }));
        best.labAssignments = labSchedule.assignments.map((assignment) => ({
          ...assignment,
          slot: { ...assignment.slot },
        }));
        const assignedTheoryIds = new Set(
          best.theoryAssignments.map((a) => a.id)
        );
        best.unassignedTheory = theoryClasses.filter(
          (theory) => !assignedTheoryIds.has(theory.id)
        );
        best.unassignedLab = labSchedule.unassigned;
      }
      return;
    }

    const demand = theoryClasses[index];
    if (DEBUG_MODE && index < 10) {
      const currentPath = state.theoryAssignments
        .map((a) => `${a.label}@${a.slot.day}`)
        .join(" → ");
      debug(
        `\n--- [${index + 1}/${theoryClasses.length}] Processing: ${
          demand.label
        } (Batch: ${demand.batchId}, Section: ${demand.sectionId || "N/A"}) ---`
      );
      debug(`Current path: ${currentPath || "(empty)"}`);
    }
    let couldAssign = false;
    let triedSlots = 0;
    let constraintBlocks = { batch: 0, section: 0 };

    for (let slotIdx = 0; slotIdx < input.theorySlots.length; slotIdx += 1) {
      if (state.usedTheorySlots[slotIdx]) {
        continue;
      }
      const slot = input.theorySlots[slotIdx];
      triedSlots++;

      // Only check section-level constraint (non-consecutive sessions of the same section)
      // We don't prevent the batch from having consecutive days (different sections can be consecutive)
      if (
        demand.sectionId &&
        !canScheduleSection(
          demand.sectionId,
          slot.dayIndex,
          state.sectionSchedule
        )
      ) {
        constraintBlocks.section++;
        continue;
      }
      couldAssign = true;

      if (DEBUG_MODE && index < 10) {
        debug(`  ✓ Assigning to: ${slot.day} ${slot.slotId} ${slot.roomId}`);
        debug(`  Path length now: ${state.theoryAssignments.length + 1}`);
      }

      state.usedTheorySlots[slotIdx] = true;
      state.theoryAssignments.push({ ...demand, slot });
      addDayUsage(demand.batchId, slot.dayIndex, state.batchDayUsage);
      if (demand.sectionId) {
        addSectionDay(demand.sectionId, slot.dayIndex, state.sectionSchedule);
      }
      dfs(index + 1);
      if (demand.sectionId) {
        removeSectionDay(
          demand.sectionId,
          slot.dayIndex,
          state.sectionSchedule
        );
      }
      removeDayUsage(demand.batchId, slot.dayIndex, state.batchDayUsage);
      state.theoryAssignments.pop();
      state.usedTheorySlots[slotIdx] = false;
    }

    if (DEBUG_MODE && index < 10 && !couldAssign) {
      debug(
        `  ✗ Could not assign (tried ${triedSlots} slots, blocked by: batch=${constraintBlocks.batch}, section=${constraintBlocks.section})`
      );
      debug(`  Backtracking...`);
    }

    if (!couldAssign) {
      dfs(index + 1);
    } else {
      dfs(index + 1);
    }
  };

  dfs(0);
  return best;
}

function groupAssignmentsByDay(
  theory: TheoryAssignment[],
  lab: LabAssignment[]
): Map<string, { theory: TheoryAssignment[]; lab: LabAssignment[] }> {
  const byDay = new Map<
    string,
    { theory: TheoryAssignment[]; lab: LabAssignment[] }
  >();
  const ensureDay = (day: string) => {
    if (!byDay.has(day)) {
      byDay.set(day, { theory: [], lab: [] });
    }
    return byDay.get(day)!;
  };
  theory.forEach((assignment) => {
    const bucket = ensureDay(assignment.slot.day);
    bucket.theory.push(assignment);
  });
  lab.forEach((assignment) => {
    const bucket = ensureDay(assignment.slot.day);
    bucket.lab.push(assignment);
  });
  for (const [, bucket] of byDay.entries()) {
    bucket.theory.sort((a, b) => {
      if (a.slot.slotOrder !== b.slot.slotOrder) {
        return a.slot.slotOrder - b.slot.slotOrder;
      }
      return a.slot.roomId.localeCompare(b.slot.roomId);
    });
    bucket.lab.sort((a, b) => {
      if (a.slot.slotOrder !== b.slot.slotOrder) {
        return a.slot.slotOrder - b.slot.slotOrder;
      }
      return a.slot.roomId.localeCompare(b.slot.roomId);
    });
  }
  return byDay;
}

function printSchedule(result: ScheduleResult, weekDays: string[]): void {
  console.log("=".repeat(80));
  console.log("SCHEDULING RESULT");
  console.log("=".repeat(80));
  console.log(`Total sessions scheduled: ${result.totalAssigned}`);
  console.log(
    `Theory scheduled: ${result.theoryAssignments.length}/${
      result.theoryAssignments.length + result.unassignedTheory.length
    }`
  );
  console.log(
    `Lab scheduled: ${result.labAssignments.length}/${
      result.labAssignments.length + result.unassignedLab.length
    }`
  );

  // Check section completeness
  const sectionCompleteness = new Map<string, number>();
  result.theoryAssignments.forEach((assignment) => {
    if (assignment.sectionId) {
      const count = sectionCompleteness.get(assignment.sectionId) ?? 0;
      sectionCompleteness.set(assignment.sectionId, count + 1);
    }
  });

  const completeSections = Array.from(sectionCompleteness.entries()).filter(
    ([, count]) => count === 2
  );
  const incompleteSections = Array.from(sectionCompleteness.entries()).filter(
    ([, count]) => count !== 2
  );

  console.log(
    `\nComplete theory sections (both sessions scheduled): ${completeSections.length}`
  );
  console.log(`Incomplete theory sections: ${incompleteSections.length}`);

  if (incompleteSections.length > 0) {
    console.log("\nIncomplete sections:");
    incompleteSections.forEach(([sectionId, count]) => {
      console.log(`  ${sectionId}: ${count}/2 sessions scheduled`);
    });
  }

  const grouped = groupAssignmentsByDay(
    result.theoryAssignments,
    result.labAssignments
  );

  console.log("\n" + "=".repeat(80));
  console.log("ROUTINE BY DAY");
  console.log("=".repeat(80));

  weekDays.forEach((day) => {
    const dayBucket = grouped.get(day);
    if (!dayBucket || (!dayBucket.theory.length && !dayBucket.lab.length)) {
      return;
    }
    console.log(`\n--- ${day} ---`);
    dayBucket.theory.forEach((assignment) => {
      console.log(
        `  [Theory] ${assignment.slot.slotId.padEnd(
          8
        )} ${assignment.slot.roomId.padEnd(8)} ${assignment.label}`
      );
    });
    dayBucket.lab.forEach((assignment) => {
      console.log(
        `  [Lab]    ${assignment.slot.slotId.padEnd(
          8
        )} ${assignment.slot.roomId.padEnd(8)} ${assignment.label}`
      );
    });
  });

  if (result.unassignedTheory.length) {
    console.log("\n" + "=".repeat(80));
    console.log("UNASSIGNED THEORY SESSIONS:");
    console.log("=".repeat(80));
    result.unassignedTheory.forEach((demand) => {
      console.log(`  ${demand.label}`);
    });
  }
  if (result.unassignedLab.length) {
    console.log("\n" + "=".repeat(80));
    console.log("UNASSIGNED LAB SESSIONS:");
    console.log("=".repeat(80));
    result.unassignedLab.forEach((demand) => {
      console.log(`  ${demand.label}`);
    });
  }

  console.log("\n" + "=".repeat(80));
}

function parseArgs(argv: string[]): { inputPath: string; debug: boolean } {
  let inputPath = DEFAULT_INPUT_FILE;
  let enableDebug = false;
  for (let idx = 0; idx < argv.length; idx += 1) {
    const arg = argv[idx];
    if (arg === "-i" || arg === "--input") {
      inputPath = argv[idx + 1] ?? inputPath;
      idx += 1;
    } else if (arg === "-d" || arg === "--debug") {
      enableDebug = true;
    }
  }
  return { inputPath, debug: enableDebug };
}

function main(): void {
  try {
    const { inputPath, debug: enableDebug } = parseArgs(process.argv.slice(2));
    DEBUG_MODE = enableDebug;

    if (DEBUG_MODE) {
      console.log("\n🔍 DEBUG MODE ENABLED\n");
    }

    const rawInput = loadInput(inputPath);
    const normalized = normalizeInput(rawInput);
    const result = findMaxSchedule(normalized);

    if (DEBUG_MODE) {
      debug("\n=== CHECKPOINT: Search Complete ===");
      debug(`Total DFS iterations: (see above)`);
      debug(`Final best solution: ${result.totalAssigned} sessions`);
    }

    printSchedule(result, normalized.weekDays);
  } catch (error) {
    console.error(
      "Failed to generate routine:",
      error instanceof Error ? error.message : error
    );
    process.exitCode = 1;
  }
}

if (require.main === module) {
  console.time("Total Execution Time");
  main();
  console.timeEnd("Total Execution Time");
}

export { allocateLabs, findMaxSchedule, normalizeInput, printSchedule };
