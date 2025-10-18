# Academic Routine Generator - Implementation Plan

## Architecture Overview

**Tech Stack:**

- Frontend & Backend: Next.js 14 (App Router) + React + TypeScript + Tailwind + shadcn/ui
- API: Next.js API Routes (serverless functions)
- Optimization: Python scripts for algorithms (GA, CP-SAT, MIP) called via child_process
- Database: PostgreSQL with Prisma ORM
- Deployment: Vercel or Docker containers

## Time Slots & Room Configuration

### Default Time Slots

**Theory Slots (5 slots/day):**

- Slot 1: 8:30 AM - 10:00 AM
- Slot 2: 10:00 AM - 11:30 AM
- Slot 3: 11:30 AM - 1:00 PM
- Break: 30 minutes
- Slot 4: 1:30 PM - 3:00 PM
- Slot 5: 3:00 PM - 4:30 PM

**Lab Slots (2 slots/day):**

- Slot 1: 8:30 AM - 11:30 AM (3 hours)
- Slot 2: 1:30 PM - 4:30 PM (3 hours)

**Weekly Schedule:**

- Weekdays: 6 days (Saturday, Sunday, Monday, Tuesday, Wednesday, Friday)
- Weekend: 1 day (Thursday)

### Default Room Configuration (Customizable)

**Theory Rooms:** 18 rooms

- 5 slots each
- Total capacity: 90 slots per day

**Lab Rooms:** 12 rooms

- 2 slots each
- Total capacity: 24 slots per day

## Scheduling Constraints

### Teacher Constraints (Hard & Soft)

**Hard Constraints:**

1. No time conflicts - A teacher cannot be assigned to multiple classes at the same time
2. Each teacher must have exactly 2 weekend days (Thursday counts as weekend: Need Clearification)
3. Teacher can only teach on 3 or 4 weekdays (excluding their 2 weekend days)
4. Teachers must be assigned based on priority level (assign senior teachers first)
5. Teachers can only teach courses they are qualified for (preferred_courses list)

**Soft Constraints:**

1. Respect teacher course preferences
2. Minimize consecutive classes without breaks
3. Balanced distribution of classes throughout the week

### Student Constraints (Hard & Soft)

**Hard Constraints:**

1. Students in the same batch cannot have more than 4 days of classes per week
2. No time conflicts - A batch cannot have multiple courses scheduled at the same time
3. Theory and lab courses must be in appropriate room types

**Soft Constraints:**

1. Minimize gaps between classes for the same batch
2. Avoid back-to-back classes in different buildings (if room location data available)
3. Prefer morning slots for core courses

### Room Constraints

**Hard Constraints:**

1. No double booking - A room cannot host multiple classes at the same time
2. Theory courses must use theory rooms (18 available by default)
3. Lab courses must use lab rooms (12 available by default)
4. Room capacity must accommodate section size

### System Constants

- Number of batches (configurable)
- Number of courses per batch (configurable)
- Number of sections per course per batch (configurable)
- Number of teachers (configurable)
- Room counts (customizable, defaults: 18 theory, 12 lab)

## Data Models & Database Schema

### Prisma Schema Entities

**Teacher**

- id, name, email, phone
- priority_level (1=Senior, 2=Mid, 3=Junior)
- max_days_per_week (3 or 4)
- required_weekends (default: 2)
- preferred_course_ids (array)
- created_at, updated_at

**Course**

- id, name, code, type (THEORY/LAB)
- batch_id, credits, hours_per_week
- created_at, updated_at

**Batch**

- id, name, semester, year
- sections_count
- created_at, updated_at

**Room**

- id, name, building, floor
- type (THEORY/LAB), capacity
- is_active
- created_at, updated_at

**TimeSlot**

- id, day (enum: SAT, SUN, MON, TUE, WED, THU, FRI)
- slot_number (1-5 for theory, 1-2 for lab)
- start_time, end_time
- type (THEORY/LAB)

**Schedule (Generated Routine)**

- id, schedule_set_id, course_id, teacher_id
- room_id, timeslot_id, section_number
- batch_id
- created_at

**ScheduleSet (Metadata for generated routines)**

- id, name, semester, algorithm_used
- parameters (JSON), status (PENDING/GENERATING/COMPLETED/FAILED)
- generation_time_seconds, fitness_score
- created_at, updated_at

## Frontend Features & Pages

### 1. Dashboard (`/`)

- Overview cards: Total teachers, courses, batches, rooms
- Recent schedule generations
- Quick actions: Generate new routine, view latest routine
- System health indicators

### 2. Data Management (`/manage`)

**Teachers Tab (`/manage/teachers`)**

- Table with search, filter, sort
- Add/Edit teacher dialog with form validation
- Fields: name, email, phone, priority level, max days, preferred courses
- Bulk import via CSV

**Courses Tab (`/manage/courses`)**

- Table grouped by batch
- Add/Edit course dialog
- Fields: name, code, type, batch, credits, hours per week
- Course prerequisites (optional)

**Batches Tab (`/manage/batches`)**

- Card grid or table view
- Add/Edit batch dialog
- Fields: name, semester, year, sections count

**Rooms Tab (`/manage/rooms`)**

- Separate tables for Theory and Lab rooms
- Add/Edit/Activate/Deactivate rooms
- Fields: name, building, floor, type, capacity

### 3. Generate Routine (`/generate`)

**Step 1: Configuration**

- Select semester, batches to include
- Configure room availability (override defaults)

**Step 2: Algorithm Selection**

- Radio buttons: Genetic Algorithm, CP-SAT, MIP
- Algorithm-specific parameter tuning (population size, generations, mutation rate, etc.)

**Step 3: Constraint Weights**

- Sliders for soft constraint priorities
- Preview constraint summary

**Step 4: Generate**

- Start button → API call
- Real-time progress updates (WebSocket or polling)
- Progress bar showing: validation → initialization → optimization → finalization
- Display fitness score and constraint violations

### 4. View Routine (`/routine/[id]`)

**Perspectives (Tabs):**

- Teacher View: Select teacher → see their weekly schedule
- Student/Batch View: Select batch & section → see weekly schedule
- Room View: Select room → see occupancy schedule
- Master Grid: Complete timetable overview

**Features:**

- Interactive calendar grid (7 days × 5/2 slots)
- Color coding by course type/batch
- Hover tooltips: full details (teacher, room, course, section)
- Filter by day, time slot
- Search functionality
- Conflict highlights (if any remain)

### 5. Export (`/routine/[id]/export`)

- Generate PDF options:
- Teacher-wise schedules (all teachers, each on separate page)
- Batch-wise schedules (all batches/sections)
- Room-wise schedules
- Master schedule
- Export to Excel with formatted sheets
- Print-friendly layouts

### shadcn/ui Components to Use

- `Form`, `Input`, `Select`, `Button`, `Table`, `DataTable`
- `Card`, `Dialog`, `Sheet`, `Tabs`, `Badge`, `Label`
- `Popover`, `Dropdown Menu`, `Toast`, `Alert`
- `Progress`, `Skeleton`, `Separator`, `ScrollArea`
- Icons: `lucide-react` (Users, BookOpen, Calendar, Building, Download, Play, etc.)

## Backend Architecture (Next.js API Routes)

### API Routes Structure

```
/app/api/
├── teachers/
│   ├── route.ts (GET all, POST create)
│   └── [id]/route.ts (GET, PUT, DELETE)
├── courses/
│   ├── route.ts
│   └── [id]/route.ts
├── batches/
│   ├── route.ts
│   └── [id]/route.ts
├── rooms/
│   ├── route.ts
│   └── [id]/route.ts
├── schedule/
│   ├── generate/route.ts (POST - trigger generation)
│   ├── status/[jobId]/route.ts (GET - polling status)
│   ├── [id]/route.ts (GET - fetch generated schedule)
│   └── export/route.ts (POST - export PDF/Excel)
└── timeslots/route.ts (GET - fetch all time slots)
```

### Schedule Generation Flow

1. **POST /api/schedule/generate**

- Validate input data (all entities exist, constraints feasible)
- Create ScheduleSet record with status=PENDING
- Spawn Python script as child process with parameters
- Return job ID immediately
- Python script updates status in DB during execution

2. **GET /api/schedule/status/[jobId]**

- Query ScheduleSet by ID
- Return status, progress, current fitness score
- If completed, return schedule_id

3. **GET /api/schedule/[id]**

- Fetch all Schedule entries for schedule_set_id
- Join with Teacher, Course, Room, TimeSlot, Batch
- Return structured data for UI rendering

4. **POST /api/schedule/export**

- Accept schedule_id and format (pdf/excel)
- Generate file using appropriate library
- Return file download or URL

## Optimization Algorithms (Python Scripts)

### Common Structure

**Input (JSON via stdin):**

```json
{
"teachers": [...],
"courses": [...],
"batches": [...],
"rooms": [...],
"timeslots": [...],
"algorithm": "ga|cpsat|mip",
"parameters": {...},
"constraint_weights": {...}
}
```

**Output (JSON via stdout):**

```json
{
"status": "success|error",
"schedule": [...],
"fitness_score": 0.95,
"violations": [],
"execution_time": 45.2
}
```

### A. Genetic Algorithm Implementation

**File:** `scripts/ga_scheduler.py`

**Chromosome Encoding:**

- Each gene = (course_id, section, teacher_id, room_id, timeslot_id)
- Chromosome = list of genes covering all course sections

**Fitness Function:**

- Hard constraint violations: Heavy penalty (1000 points each)
- Soft constraint violations: Light penalty (1-10 points each)
- Fitness = 1 / (1 + total_penalty)

**Operators:**

- Selection: Tournament or Roulette Wheel
- Crossover: Uniform crossover maintaining gene integrity
- Mutation: Swap room/timeslot/teacher for random genes
- Elitism: Keep top 10% each generation

**Parameters:**

- population_size: 100-500
- generations: 100-1000
- crossover_rate: 0.7-0.9
- mutation_rate: 0.01-0.1

### B. CP-SAT Solver Implementation

**File:** `scripts/cpsat_scheduler.py`

**Decision Variables:**

- `x[teacher, course, section, room, timeslot]` = 1 if assigned, 0 otherwise

**Hard Constraints (must be satisfied):**

1. Each course section assigned exactly once
2. Teacher conflict: sum(x[t,*,*,*,slot]) <= 1 for each teacher t, slot
3. Room conflict: sum(x[*,*,*,r,slot]) <= 1 for each room r, slot
4. Teacher max days: count_days(x[t,*,*,*,*]) <= max_days[t]
5. Teacher weekends: count_weekends(x[t,*,*,*,*]) >= 2
6. Batch max days: count_days(x[*,courses_of_batch,*,*,*]) <= 4
7. Room type match: theory courses → theory rooms, labs → lab rooms

**Soft Constraints (minimize violations):**

1. Gap minimization for batches
2. Teacher preferences
3. Even distribution

**Solver:** Google OR-Tools CP-SAT with timeout

### C. MIP Solver Implementation

**File:** `scripts/mip_scheduler.py`

**Decision Variables:**

- Binary: `x[t,c,s,r,slot]` ∈ {0,1}
- Continuous: penalty variables for soft constraints

**Objective Function:**

- Minimize: w1×hard_violations + w2×soft_violations

**Constraints:**

- Similar to CP-SAT but formulated as linear inequalities
- Use PuLP or Pyomo library
- Solver: CBC (open source) or Gurobi (if available)

### Constraint Validation Module

**File:** `scripts/constraint_validator.py`

**Functions:**

- `validate_teacher_constraints(schedule)`
- `validate_student_constraints(schedule)`
- `validate_room_constraints(schedule)`
- `calculate_fitness_score(schedule, weights)`
- `generate_violation_report(schedule)`

## Database Schema (Prisma)

```prisma
enum CourseType {
THEORY
LAB
}

enum RoomType {
THEORY
LAB
}

enum Day {
SAT
SUN
MON
TUE
WED
THU
FRI
}

enum ScheduleStatus {
PENDING
GENERATING
COMPLETED
FAILED
}

model Teacher {
id                 String    @id @default(uuid())
name               String
email              String?   @unique
phone              String?
priorityLevel      Int       // 1=Senior, 2=Mid, 3=Junior
maxDaysPerWeek     Int       @default(4) // 3 or 4
requiredWeekends   Int       @default(2)
preferredCourseIds String[]
schedules          Schedule[]
createdAt          DateTime  @default(now())
updatedAt          DateTime  @updatedAt
}

model Course {
id             String     @id @default(uuid())
name           String
code           String     @unique
type           CourseType
batchId        String
batch          Batch      @relation(fields: [batchId], references: [id])
credits        Int
hoursPerWeek   Int
schedules      Schedule[]
createdAt      DateTime   @default(now())
updatedAt      DateTime   @updatedAt
}

model Batch {
id            String     @id @default(uuid())
name          String
semester      String
year          Int
sectionsCount Int
courses       Course[]
schedules     Schedule[]
createdAt     DateTime   @default(now())
updatedAt     DateTime   @updatedAt
}

model Room {
id         String     @id @default(uuid())
name       String     @unique
building   String?
floor      String?
type       RoomType
capacity   Int
isActive   Boolean    @default(true)
schedules  Schedule[]
createdAt  DateTime   @default(now())
updatedAt  DateTime   @updatedAt
}

model TimeSlot {
id          String     @id @default(uuid())
day         Day
slotNumber  Int        // 1-5 for theory, 1-2 for lab
startTime   String     // HH:mm format
endTime     String
type        CourseType
schedules   Schedule[]
createdAt   DateTime   @default(now())

@@unique([day, slotNumber, type])
}

model ScheduleSet {
id                    String         @id @default(uuid())
name                  String
semester              String
algorithmUsed         String         // "ga", "cpsat", "mip"
parameters            Json
status                ScheduleStatus @default(PENDING)
generationTimeSeconds Float?
fitnessScore          Float?
schedules             Schedule[]
createdAt             DateTime       @default(now())
updatedAt             DateTime       @updatedAt
}

model Schedule {
id             String      @id @default(uuid())
scheduleSetId  String
scheduleSet    ScheduleSet @relation(fields: [scheduleSetId], references: [id], onDelete: Cascade)
courseId       String
course         Course      @relation(fields: [courseId], references: [id])
teacherId      String
teacher        Teacher     @relation(fields: [teacherId], references: [id])
roomId         String
room           Room        @relation(fields: [roomId], references: [id])
timeslotId     String
timeslot       TimeSlot    @relation(fields: [timeslotId], references: [id])
sectionNumber  Int
batchId        String
batch          Batch       @relation(fields: [batchId], references: [id])
createdAt      DateTime    @default(now())

@@unique([scheduleSetId, courseId, sectionNumber])
}
```

## Implementation Workflow

1. **Setup & Configuration**

- Initialize Next.js with TypeScript
- Install and configure shadcn/ui, Tailwind
- Setup PostgreSQL and Prisma
- Create initial migrations

2. **Data Layer**

- Define Prisma schema
- Generate Prisma Client
- Seed default data (time slots, sample rooms)

3. **API Development**

- Build CRUD APIs for all entities
- Implement validation middleware
- Create error handling utilities

4. **Frontend - Data Management**

- Build reusable form components
- Create data tables with shadcn/ui DataTable
- Implement CRUD operations with optimistic updates

5. **Algorithm Development**

- Implement GA, CP-SAT, MIP in Python
- Create constraint validator
- Test with sample data

6. **Frontend - Generation Flow**

- Build generation wizard
- Implement real-time status polling
- Create progress visualization

7. **Frontend - Routine Viewer**

- Build interactive timetable component
- Implement perspective switcher
- Add filtering and search

8. **Export Functionality**

- PDF generation (jsPDF or Puppeteer)
- Excel export (xlsx library)
- Styled templates

9. **Testing & Optimization**

- Unit tests for algorithms
- Integration tests for API
- Performance optimization
- UI/UX refinement

10. **Deployment**

- Docker configuration
- Environment variables setup
- Database migration strategy
- Deploy to Vercel or VPS
