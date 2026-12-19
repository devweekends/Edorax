// Career guides at /guides/<slug>, one entry per guide. GuidePage in guide-page.tsx draws every
// entry the same way, so a new guide is a new entry here.
//
// Rules for the copy: every fact about a role comes from a source listed in `sources` (company
// pages and job postings read on the date in `checked`); numbers from postings are quoted with
// the posting and its date; courses are linked only when they are live in the catalog; no
// invented quotes, numbers or trainer names. No em dashes.

export type GuideLink = { label: string; href: string };

export type GuideCourse = {
  /** Catalog slug: the link is /catalog/<slug>. Live courses only. */
  slug: string;
  /** A link other than /catalog/<slug>, for labs. */
  href?: string;
  title: string;
  why: string;
};

export type GuideStage = {
  title: string;
  line: string;
  courses: GuideCourse[];
};

export type GuideGap = {
  title: string;
  why: string;
  /** Free outside material from the organisation that owns the topic, when there is one. */
  resource?: GuideLink;
};

export type GuideSource = { id: string; label: string; href: string };

export type GuideContent = {
  slug: string;
  /** Short name used in links and on the guides list. */
  name: string;
  teaser: string;
  /** The tab title, and a description of 120 to 160 characters. */
  seo: { title: string; description: string };
  /** The date the sources were read, shown on the page. ISO date. */
  checked: string;
  eyebrow: string;
  headline: string;
  headlineMark: string;
  lead: [string, string];
  /** What the job is, three short paragraphs, each with its source ids. */
  whatItIs: { title: string; body: string; sources: string[] }[];
  quote: { text: string; who: string; source: string };
  compare: { role: string; focus: string; fde: string; sources: string[] }[];
  skills: { intro: string; rows: { skill: string; count: number; note: string }[]; total: number; outro: string };
  pay: { intro: string; rows: { role: string; range: string; where: string; source: string }[]; outro: string };
  gettingIn: string[];
  path: { intro: string; stages: GuideStage[] };
  gaps: { intro: string; items: GuideGap[] };
  questions: [string, string][];
  sources: GuideSource[];
  closing: { title: string; line: string };
};

// Infrastructure stage, in the order a learner should take it: Linux, then containers, then
// Kubernetes, then the tools that set up and configure environments.
const INFRA_COURSES: GuideCourse[] = [
  { slug: "shell-labs", href: "/labs/shell", title: "Shell labs in the free desktop app", why: "Real Linux machines and containers to break and fix: Linux, Docker, Ansible and Kubernetes tasks." },
  { slug: "linux-in-practice", title: "Linux in Practice", why: "Find your way on a customer's server and fix what is wrong." },
  { slug: "docker-in-practice", title: "Docker in Practice", why: "Package, run and debug what you built, anywhere." },
  { slug: "kubernetes-in-practice", title: "Kubernetes in Practice", why: "Run, roll out and fix services in the cluster many customers use." },
  { slug: "terraform-in-practice", title: "Terraform in Practice", why: "Set up a customer's environment the same way every time." },
  { slug: "ansible-in-practice", title: "Ansible in Practice", why: "Configure many servers safely, and run it again." },
  { slug: "networking", title: "Networking, Hands On", why: "Debug the connection between your code and theirs." },
];

export const GUIDES: GuideContent[] = [
  {
    slug: "forward-deployed-engineer",
    name: "Forward Deployed Engineer",
    teaser: "What the job is, what 12 real postings ask for, and a learning path to get ready.",
    seo: {
      title: "Forward Deployed Engineer: role, skills and learning path",
      description:
        "What a Forward Deployed Engineer does, what 12 job postings from 8 companies ask for, stated pay and travel, and a course path to get ready.",
    },
    checked: "2026-12-13",
    eyebrow: "Career guide",
    headline: "Forward Deployed Engineer:",
    headlineMark: "what the job is and how to get ready",
    lead: [
      "A Forward Deployed Engineer, often called an FDE, is a software engineer who works with one customer at a time. They go to the customer, learn the real problem, and build working software on their company's product until the customer gets the result they need.",
      "Companies that sell AI products hire many FDEs today. We read Palantir's own description of the role and 12 current job postings from 8 companies, then mapped each skill they ask for to a course you can take.",
    ],
    whatItIs: [
      {
        title: "One customer, many skills",
        body: "Palantir, where the role began, calls its forward deployed engineers Deltas. A Delta joins a team that supports one customer, deploys the company's software for that customer, and is measured on the customer's goal.",
        sources: ["S1"],
      },
      {
        title: "From the first meeting to production",
        body: "The postings describe the whole delivery: meet the customer, find and scope the problem, design, build, and roll out to real users. Most of them say the engineer writes production code, often inside the customer's own systems.",
        sources: ["S3", "S4", "S6", "S10"],
      },
      {
        title: "Bring what you learn back",
        body: "Many postings also ask the FDE to turn work they repeat for customers into tools, guides or product features, and to tell the product team what customers need.",
        sources: ["S3", "S5", "S6", "S10"],
      },
    ],
    quote: {
      text: "one capability, many customers ... one customer, many capabilities",
      who: "Palantir's engineering blog, on its two engineering roles: a Dev, then a Delta",
      source: "S1",
    },
    compare: [
      {
        role: "Software engineer on a product team",
        focus: "Owns one part of the product, used by many customers.",
        fde: "Works for one customer's result, and changes the product only when that customer needs it.",
        sources: ["S1"],
      },
      {
        role: "Consultant",
        focus: "Palantir's Deltas describe a consultant's work as a one-time analysis, recommendation or solution.",
        fde: "Builds a solution that lasts, with the customer, and does much more engineering.",
        sources: ["S1"],
      },
      {
        role: "Solutions engineer or solutions architect",
        focus: "Usually advises and designs. OpenAI lists these as separate people on the same customer account.",
        fde: "Writes and ships the code.",
        sources: ["S5"],
      },
    ],
    skills: {
      intro: "We read 12 FDE job postings from Palantir, OpenAI, Anthropic, Scale AI, Databricks, Ramp, Harvey and ElevenLabs. This is how many of the 12 name each skill.",
      total: 12,
      rows: [
        { skill: "Working with customers and explaining clearly", count: 12, note: "Every posting." },
        { skill: "Writing production code (Python, TypeScript or similar)", count: 11, note: "One posting, for finance experts, lists it as a plus." },
        { skill: "AI and LLM work: agents, evaluations, prompts, retrieval", count: 9, note: "Agents in 6, evaluations in 5." },
        { skill: "Data, databases, APIs and integrations", count: 8, note: "Connecting the product to the customer's systems." },
        { skill: "Telling the product team what customers need", count: 8, note: "Feedback that shapes the product." },
        { skill: "Scoping a vague problem into a plan", count: 6, note: "Turning \"we want AI\" into a project." },
        { skill: "Cloud platforms (AWS, Azure, Google Cloud)", count: 4, note: "Named in a third of the postings." },
      ],
      outro: "Twelve postings is a small sample, so read these as signals, not as market percentages. Travel is stated in 10 of the 12, from about a fifth to half of the time.",
    },
    pay: {
      intro: "Some postings state a pay range. These are the ranges as written in three of them on the date we read them. They are base pay for one location each, and postings change.",
      rows: [
        { role: "OpenAI, Forward Deployed Engineer", range: "$185K to $300K, plus equity", where: "San Francisco", source: "S3" },
        { role: "Anthropic, Forward Deployed Engineer", range: "$280,000 to $320,000 a year", where: "New York, San Francisco, Seattle", source: "S6" },
        { role: "Scale AI, Frontier Agents Engineer (Forward Deployed)", range: "$180,000 to $225,000 base", where: "San Francisco, New York, Seattle", source: "S8" },
      ],
      outro: "The postings ask for different experience: from 1 year after college at Palantir to 5 or more years at OpenAI. ElevenLabs says customer work from student clubs or side projects counts.",
    },
    gettingIn: [
      "Build things for real people, not only for practice. Postings ask for proof that you shipped software someone used.",
      "Practise turning a vague request into a scoped plan, and say it back to the customer in plain words.",
      "Learn to build and measure an AI feature: an agent or a retrieval system, plus the tests that show it works.",
      "Get comfortable inside someone else's system: their APIs, their data, their cloud and their rules.",
    ],
    path: {
      intro: "Take the stages in this order. Soft skills come first because every one of the 12 postings asks for them, and they are what most engineers practise least. Each course is hands-on: you write code, run labs or answer for a mentor.",
      stages: [
        {
          title: "1. Soft skills first, about an hour to start",
          line: "Start with the opening module of one of these, about an hour, then keep the rest going beside the technical stages.",
          courses: [
            { slug: "cause-and-effect", title: "Solve the Real Problem", why: "Opens with client discovery: the request is not always the need." },
            { slug: "communication", title: "Communication and Articulating Ideas", why: "Start with the point and explain a technical idea simply." },
            { slug: "business-communication", title: "Professional and Business Communication", why: "Updates, emails and meetings with people outside your team." },
            { slug: "ownership", title: "Ownership, Initiative and Adaptability", why: "Own the customer's outcome, not only your task." },
          ],
        },
        {
          title: "2. Solution architecture",
          line: "Design a system that fits the customer's cloud, security and budget.",
          courses: [
            { slug: "aws-in-practice", title: "AWS in Practice: Design It, Secure It, Price It", why: "Design, secure and price a solution on the most common cloud." },
          ],
        },
        {
          title: "3. Crack the agentic AI interview",
          line: "Most FDE hiring today is for AI products: 9 of the 12 postings ask for AI skills.",
          courses: [
            { slug: "ai-engineering-interview", title: "Cracking the AI Engineering and Agentic AI Interview", why: "Language models, retrieval, agents and evaluation, as interviews ask them." },
            { slug: "forward-deployed-engineering", title: "Forward Deployed Engineering: Take One AI Project from Scoping to Handover", why: "Run one customer AI project from the first meeting to the handover, the whole job in one course." },
            { slug: "ai-evals-harnesses", title: "AI Evals and Harnesses", why: "Write the evaluations that tell a customer the AI is good enough." },
          ],
        },
        {
          title: "4. System design",
          line: "Design for scale and failure, and find your way in a system of services.",
          courses: [
            { slug: "system-design", title: "System Design, Hands On", why: "Build it, break it and explain the trade-offs." },
            { slug: "microservices-crash-course", title: "Microservices Crash Course", why: "Calls, messages, retries and traces across services, in about 11 hours." },
          ],
        },
        {
          title: "5. Software engineering principles and data",
          line: "The coding and data skills the postings take for granted.",
          courses: [
            { slug: "software-engineering-concepts", title: "Software Engineering Concepts, Hands On", why: "How real apps are built: layers, data, errors and tests." },
            { slug: "database-challenges", title: "Database Challenges: Races, Locks and Transactions", why: "The data bugs you meet in a customer's production system." },
          ],
        },
        {
          title: "6. Hands-on infrastructure labs",
          line: "Deploy and fix what you built where the customer runs it.",
          courses: INFRA_COURSES,
        },
      ],
    },
    gaps: {
      intro: "One skill in the postings is not taught on Edorax yet. Until it is, this free material comes from the organisation that owns the topic.",
      items: [
        { title: "Python for engineering work", why: "11 of the 12 postings ask for production code, and Python is the language named most. Edorax exercises use JavaScript.", resource: { label: "The Python Tutorial (python.org)", href: "https://docs.python.org/3/tutorial/" } },
      ],
    },
    questions: [
      [
        "Is a Forward Deployed Engineer a sales job?",
        "Mostly not. The postings we read hire engineers who write production code. Some companies use the title for roles closer to sales engineering or consulting, so read each posting for how much code it expects.",
      ],
      [
        "Do I need AI experience to become an FDE?",
        "9 of the 12 postings we read ask for AI or LLM skills, such as building agents or evaluating them. The rest ask for strong engineering and customer skills. AI skills widen your options a lot today.",
      ],
      [
        "How much do FDEs travel?",
        "10 of the 12 postings state travel. It ranges from about 20 percent to up to 50 percent of the time, to customer sites.",
      ],
      [
        "Can I become an FDE early in my career?",
        "Some companies hire soon after college: Palantir's posting asks for 1 year or more. Others ask for 4 to 7 years. Projects you built for real users, including in student clubs, count at some companies.",
      ],
    ],
    sources: [
      { id: "S1", label: "Palantir, \"Dev versus Delta: Demystifying engineering roles at Palantir\" (2019)", href: "https://blog.palantir.com/dev-versus-delta-demystifying-engineering-roles-at-palantir-ad44c2a6e87" },
      { id: "S2", label: "Palantir, Forward Deployed Software Engineer (job posting)", href: "https://jobs.lever.co/palantir/7ea66860-ae93-4139-9388-b7284cb33f37" },
      { id: "S3", label: "OpenAI, Forward Deployed Engineer, San Francisco (job posting)", href: "https://jobs.ashbyhq.com/openai/967f94aa-1706-4dba-ac89-bfbc2c38b688" },
      { id: "S4", label: "OpenAI, Forward Deployed Engineer, AI Infra (job posting)", href: "https://jobs.ashbyhq.com/openai/7472e486-0aa6-4f9d-86da-2105a42b2dce" },
      { id: "S5", label: "OpenAI, Forward Deployed Software Engineer, New York (job posting)", href: "https://jobs.ashbyhq.com/openai/533c0fc9-b773-476d-9f96-a0528efbab0e" },
      { id: "S6", label: "Anthropic, Forward Deployed Engineer (job posting)", href: "https://job-boards.greenhouse.io/anthropic/jobs/5302966008" },
      { id: "S7", label: "Anthropic, Forward Deployed Engineer, Munich (job posting)", href: "https://job-boards.greenhouse.io/anthropic/jobs/5391016008" },
      { id: "S8", label: "Scale AI, Frontier Agents Engineer, Forward Deployed Engineering (job posting)", href: "https://job-boards.greenhouse.io/scaleai/jobs/4694861005" },
      { id: "S9", label: "Databricks, Forward Deployed Engineer, Full Stack (job posting)", href: "https://www.databricks.com/company/careers/professional-services-operations/forward-deployed-engineer-8462016002" },
      { id: "S10", label: "Ramp, Software Engineer, Forward Deployed, AI Solutions (job posting)", href: "https://jobs.ashbyhq.com/ramp/b614563f-3ce6-4dca-b5ba-0e5a6c8bda27" },
      { id: "S11", label: "Ramp, Software Engineer, Forward Deployed, Enterprise Product (job posting)", href: "https://jobs.ashbyhq.com/ramp/09360e92-fc95-4ba6-9611-dfefd60b13ce" },
      { id: "S12", label: "Harvey, Forward Deployed Finance Engineer (job posting)", href: "https://jobs.ashbyhq.com/harvey/fb3ecf9e-9379-4839-817c-f620a3e6034d" },
      { id: "S13", label: "ElevenLabs, Forward Deployed Engineer (job posting)", href: "https://jobs.ashbyhq.com/ElevenLabs/6c4c57c1-ec72-42ba-af3a-eb7aebbde2e6" },
    ],
    closing: {
      title: "Start with one course this week.",
      line: "Pick the stage you are weakest in. Every course starts free to preview.",
    },
  },
];

export function guidePath(slug: string): string {
  return `/guides/${slug}`;
}

export function findGuide(slug: string): GuideContent | undefined {
  return GUIDES.find((guide) => guide.slug === slug);
}
