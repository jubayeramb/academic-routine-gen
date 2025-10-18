# Academic Routine Generator

This tool generates optimal academic routines (class schedules) based on various constraints and resources.

## Features

- **Constraint-Based Scheduling**: Uses a depth-first search algorithm with backtracking to find the maximum possible routine combination
- **Generic Design**: Easy to add new constraints as requirements evolve
- **Multiple Input Formats**: Supports both array-based and object-based course definitions

## Constraints

### Hard Constraints

1. **No Consecutive Class Days per Batch**: A batch (e.g., 221) cannot have classes on consecutive days (e.g., both Saturday and Monday are not allowed)

2. **Theory Sections Must Have Exactly 2 Sessions on Different Days**:

   - Each theory section requires exactly 2 class sessions per week
   - These 2 sessions must be scheduled on 2 different, non-consecutive days
   - A section cannot have multiple sessions on the same day

3. **Lab Sections Must Have Exactly 1 Day**: Each lab section requires exactly 1 session per week

4. **Lab-Theory Day Matching**: Lab classes for a batch must be scheduled only on days when that batch has theory classes

5. **Room & Time Slot Uniqueness**: Each room-time slot combination can only be used once per day

## Input Format

The tool accepts JSON input with the following structure:

```json
{
  "timeSlots": {
    "theory": [
      { "id": "T1", "start": "08:30:AM", "end": "10:00:AM", "slot": 1 },
      { "id": "T2", "start": "10:00:AM", "end": "11:30:AM", "slot": 2 }
    ],
    "lab": [{ "id": "L1", "start": "08:30:AM", "end": "11:30:AM", "slot": 1 }]
  },
  "weekDays": ["Sat", "Mon", "Wed", "Fri"],
  "rooms": {
    "theory": {
      "count": 2,
      "rooms": ["TR101", "TR102"]
    },
    "lab": {
      "count": 4,
      "rooms": ["LR101", "LR102", "LR103", "LR104"]
    }
  },
  "coursesToSchedule": {
    "221": {
      "courseCode": "CSE207",
      "sections": 3
    }
  },
  "labCourseSections": {
    "221": {
      "courseCode": "CSE207",
      "labSections": 6
    }
  }
}
```

### Alternative Array Format

You can also use an array-based format for courses:

```json
{
  "coursesToSchedule": [
    {
      "courseCode": "CSE 207",
      "title": "Algorithms",
      "type": "theory",
      "batch": "241",
      "sections": [{ "sectionId": "241_D1", "enrolledStudents": 40 }]
    }
  ]
}
```

## Usage

### Prerequisites

Install TypeScript and ts-node:

```bash
npm install -g typescript ts-node
```

Or use via npx:

```bash
npx ts-node routine-combinatino.ts
```

### Running the Scheduler

**Normal Mode** (default):

```bash
# With sample input
pnpm run test

# With main input
pnpm start

# Custom input
tsx routine-combination.ts --input your-file.json
```

**Debug Mode** (shows detailed simulation checkpoints):

```bash
# With sample input
pnpm run debug

# With main input
pnpm run start:debug

# Custom input with debug flag
tsx routine-combination.ts --input your-file.json --debug
# or short form: -d
```

📖 See [DEBUG-GUIDE.md](./DEBUG-GUIDE.md) for detailed debug mode documentation.

## Output

The tool provides:

1. **Summary Statistics**:

   - Total sessions scheduled
   - Theory sessions scheduled vs unassigned
   - Lab sessions scheduled vs unassigned
   - Complete vs incomplete theory sections

2. **Day-by-Day Routine**:

   - All scheduled classes organized by day
   - Time slots and room assignments
   - Clear distinction between theory and lab sessions

3. **Unassigned Sessions**:
   - List of theory sessions that couldn't be scheduled
   - List of lab sessions that couldn't be scheduled

### Example Output

```
================================================================================
SCHEDULING RESULT
================================================================================
Total sessions scheduled: 18
Theory scheduled: 12/12
Lab scheduled: 6/8

Complete theory sections (both sessions scheduled): 3
Incomplete theory sections: 0

================================================================================
ROUTINE BY DAY
================================================================================

--- Sat ---
  [Theory] T1       TR101    CSE207 221 THEORY 01 (Session 1)
  [Theory] T1       TR102    CSE207 221 THEORY 02 (Session 1)
  [Lab]    L1       LR101    CSE207 221 LAB 01

--- Wed ---
  [Theory] T1       TR101    CSE207 221 THEORY 01 (Session 2)
  [Theory] T2       TR102    CSE207 221 THEORY 02 (Session 2)
  [Lab]    L1       LR102    CSE207 221 LAB 02
```

Notice that:

- CSE207 Section 01 has Session 1 on Saturday and Session 2 on Wednesday (different days, non-consecutive) ✅
- CSE207 Section 02 has Session 1 on Saturday and Session 2 on Wednesday (different days, non-consecutive) ✅

## Algorithm

The scheduler uses a **backtracking depth-first search (DFS)** algorithm:

1. **Sort Theory Classes**: Groups sections together and ensures session 1 is scheduled before session 2

2. **DFS Exploration**:

   - For each theory session, try all available time slots
   - Check constraints before placement:
     - Batch cannot use consecutive days
     - Section's two sessions must be on non-consecutive days
     - Slot must be available (not already used)

3. **Lab Allocation**:

   - After theory placement, labs are matched using **bipartite matching**
   - Labs can only be placed on days where their batch has theory classes

4. **Optimization**: Tracks the best solution (maximum total sessions scheduled) and prunes branches that cannot improve upon it

## Adding New Constraints

The design is modular to allow easy addition of constraints:

1. Add constraint checking functions (e.g., `canUseDay`, `canScheduleSection`)
2. Update the `SearchState` interface if you need to track additional state
3. Add constraint checks in the DFS loop before placing assignments
4. Update state tracking functions (add/remove operations)

## Project Structure

- `routine-combinatino.ts` - Main scheduling algorithm and CLI
- `input.json` - Default input file
- `sample-input.json` - Example input with simplified data

## Future Enhancements

Potential constraints to add:

- Teacher availability and preferences
- Minimum/maximum gap between sessions
- Room capacity vs enrolled students
- Special equipment requirements for labs
- Block scheduling (multiple consecutive slots)
