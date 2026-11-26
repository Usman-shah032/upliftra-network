/**
 * Opportunity pathways shown on the Opportunities page.
 *
 * This is a temporary static source. Once the backend exists these records
 * move to the database and this file becomes a fetch helper. Entries are
 * informational pathways, not verified live vacancies.
 */

import type { Opportunity, OpportunityCategory } from '../types/content'

/** Filter categories in the order they appear on the page. */
export const opportunityCategories: OpportunityCategory[] = [
  'Jobs',
  'Internships',
  'Scholarships',
  'Fellowships',
  'Workshops',
  'Competitions',
]

export const opportunities: Opportunity[] = [
  {
    id: 1,
    title: 'Junior Software Developer',
    category: 'Jobs',
    field: 'Software Engineering',
    level: 'Entry-Level Role',
    location: 'Pakistan',
    format: 'On-site / Hybrid',
    summary:
      'Start a career building, testing and maintaining software applications.',
    description:
      'Junior software developers implement features, fix bugs, test applications and collaborate with development teams.',
    eligibility:
      'Programming fundamentals, problem-solving skills and personal projects are useful. Employers may require a relevant degree or equivalent experience.',
    skills: ['JavaScript', 'TypeScript', 'React', 'Git'],
    benefits: [
      'Professional development experience',
      'Team collaboration',
      'Portfolio projects',
    ],
    deadline: 'Depends on employer',
  },
  {
    id: 2,
    title: 'Frontend Developer Internship',
    category: 'Internships',
    field: 'Web Development',
    level: 'Student / Graduate Internship',
    location: 'Pakistan / Worldwide',
    format: 'Remote / On-site',
    summary:
      'Gain experience creating responsive websites and interactive interfaces.',
    description:
      'Frontend interns work with HTML, CSS, JavaScript and frameworks to implement designs and integrate APIs.',
    eligibility:
      'Suitable for students and recent graduates with foundational web development knowledge. Requirements vary by provider.',
    skills: ['HTML', 'CSS', 'JavaScript', 'React'],
    benefits: [
      'Practical coding experience',
      'Portfolio development',
      'Team workflows',
    ],
    deadline: 'Depends on provider',
  },
  {
    id: 3,
    title: 'Junior Data Analyst',
    category: 'Jobs',
    field: 'Data Analytics',
    level: 'Entry-Level Role',
    location: 'Pakistan / Worldwide',
    format: 'Remote / Hybrid / On-site',
    summary:
      'Explore data analysis, reporting and business intelligence career opportunities.',
    description:
      'Data analysts clean data, identify trends, prepare reports and create dashboards to support business decisions.',
    eligibility:
      'Analytical thinking and spreadsheet skills are useful. SQL, visualization tools or a relevant degree may be required.',
    skills: ['Excel', 'SQL', 'Python', 'Power BI'],
    benefits: [
      'Data analysis experience',
      'Dashboard projects',
      'Reporting skills',
    ],
    deadline: 'Depends on employer',
  },
  {
    id: 4,
    title: 'Cloud Engineering Internship',
    category: 'Internships',
    field: 'Cloud Computing',
    level: 'Student / Graduate Internship',
    location: 'Pakistan / Worldwide',
    format: 'Remote / Hybrid',
    summary:
      'Learn cloud infrastructure, deployment, monitoring and automation.',
    description:
      'Cloud interns may assist with deploying applications, managing cloud resources and troubleshooting infrastructure.',
    eligibility:
      'Basic networking, Linux and operating-system knowledge is beneficial. Cloud requirements vary by provider.',
    skills: ['AWS', 'Azure', 'Linux', 'Docker'],
    benefits: [
      'Cloud platform experience',
      'Deployment practice',
      'Infrastructure knowledge',
    ],
    deadline: 'Depends on provider',
  },
  {
    id: 5,
    title: 'Junior Cybersecurity Analyst',
    category: 'Jobs',
    field: 'Cybersecurity',
    level: 'Entry-Level Security Role',
    location: 'Pakistan / Worldwide',
    format: 'On-site / Hybrid / Remote',
    summary:
      'Explore security monitoring, incident investigation and SOC career paths.',
    description:
      'Security analysts review alerts, investigate suspicious activity, document incidents and help protect systems.',
    eligibility:
      'Networking and operating-system fundamentals are useful. Employers may require security knowledge, certifications or shift availability.',
    skills: ['Networking', 'Linux', 'SIEM', 'Incident Response'],
    benefits: [
      'Security investigation skills',
      'Monitoring experience',
      'Practical security labs',
    ],
    deadline: 'Depends on employer',
  },
  {
    id: 6,
    title: 'AI and Machine Learning Internship',
    category: 'Internships',
    field: 'Artificial Intelligence',
    level: 'Student / Graduate Internship',
    location: 'Pakistan / Worldwide',
    format: 'Remote / Hybrid',
    summary:
      'Explore AI applications, machine learning experiments and data preparation.',
    description:
      'Interns may prepare datasets, test models, evaluate results and integrate AI capabilities into applications.',
    eligibility:
      'Python and analytical thinking are useful. Some programs require mathematics, statistics or machine learning fundamentals.',
    skills: ['Python', 'Machine Learning', 'Data Analysis', 'APIs'],
    benefits: [
      'AI project experience',
      'Model evaluation',
      'Portfolio development',
    ],
    deadline: 'Depends on provider',
  },
  {
    id: 7,
    title: 'Undergraduate Scholarship Opportunities',
    category: 'Scholarships',
    field: 'Undergraduate Education',
    level: 'Undergraduate Applicants',
    location: 'Pakistan / International',
    format: 'Application-Based',
    summary:
      'Find funding pathways for eligible students pursuing undergraduate education.',
    description:
      'Undergraduate scholarships may cover tuition, living expenses or other educational costs according to the award.',
    eligibility:
      'Requirements may include academic results, financial need, nationality and admission to an eligible institution.',
    skills: ['Academic Planning', 'Research', 'Documentation'],
    benefits: [
      'Explore education funding',
      'Understand eligibility',
      'Plan applications',
    ],
    deadline: 'Varies by scholarship',
  },
  {
    id: 8,
    title: "International Master's Scholarships",
    category: 'Scholarships',
    field: 'Postgraduate Education',
    level: "Master's Applicants",
    location: 'International',
    format: 'Application-Based',
    summary:
      'Explore financial support for eligible students planning postgraduate study abroad.',
    description:
      'Funding packages may include tuition, living stipends, travel support or research funding. Benefits vary by award.',
    eligibility:
      "May require a bachelor's degree, transcripts, language test results, references and a statement of purpose.",
    skills: ['Academic Research', 'Application Writing', 'Planning'],
    benefits: [
      'Explore international study',
      'Identify funding options',
      'Prepare application documents',
    ],
    deadline: 'Varies by scholarship',
  },
  {
    id: 9,
    title: 'Research Fellowship Opportunities',
    category: 'Fellowships',
    field: 'Research and Innovation',
    level: 'Eligible Research Applicants',
    location: 'Pakistan / International',
    format: 'Program-Dependent',
    summary:
      'Explore structured research programs, specialist training and mentorship.',
    description:
      'Research fellows may work on projects, collaborate with experts and develop subject-specific research skills.',
    eligibility:
      'Criteria depend on the program. Some accept undergraduate applicants, while others require postgraduate qualifications or experience.',
    skills: ['Research Methods', 'Technical Writing', 'Critical Thinking'],
    benefits: [
      'Research experience',
      'Expert mentorship',
      'Professional development',
    ],
    deadline: 'Varies by program',
  },
  {
    id: 10,
    title: 'Cloud and DevOps Hands-On Workshop',
    category: 'Workshops',
    field: 'Cloud Engineering',
    level: 'All Suitable Skill Levels',
    location: 'Pakistan / Worldwide',
    format: 'Online / On-site',
    summary:
      'Learn cloud deployment, containers and automation through practical exercises.',
    description:
      'A workshop may cover cloud fundamentals, Docker, deployment pipelines and infrastructure monitoring.',
    eligibility:
      'Basic computer knowledge is a useful starting point. Linux and networking knowledge may help with advanced exercises.',
    skills: ['AWS', 'Docker', 'CI/CD', 'Linux'],
    benefits: [
      'Hands-on learning',
      'Deployment practice',
      'Cloud career guidance',
    ],
    deadline: 'Depends on organizer',
  },
  {
    id: 11,
    title: 'Building AI Agents and Automation',
    category: 'Workshops',
    field: 'AI and Workflow Automation',
    level: 'All Suitable Skill Levels',
    location: 'Online / Pakistan',
    format: 'Online',
    summary:
      'Explore AI agents, automated workflows and practical AI applications.',
    description:
      'Participants learn how AI agents use tools, connect workflows and support real-world tasks. Content depends on the session.',
    eligibility:
      'A general interest in technology is enough to begin. Coding may be needed for advanced implementations.',
    skills: ['AI Tools', 'Prompt Design', 'APIs', 'Automation'],
    benefits: [
      'Understand AI agents',
      'Explore automation',
      'Develop project ideas',
    ],
    deadline: 'Depends on organizer',
  },
  {
    id: 12,
    title: 'Professional Communication and Interview Skills',
    category: 'Workshops',
    field: 'Career Development',
    level: 'Students and Job Seekers',
    location: 'Pakistan / Worldwide',
    format: 'Online / On-site',
    summary:
      'Improve workplace communication, interview preparation and presentation skills.',
    description:
      'Sessions may include professional introductions, interview practice, presentations, teamwork and workplace etiquette.',
    eligibility:
      'Suitable for students, graduates and job seekers who want to improve professional communication.',
    skills: ['Communication', 'Presentation', 'Teamwork', 'Interview Skills'],
    benefits: [
      'Interview preparation',
      'Clearer communication',
      'Workplace confidence',
    ],
    deadline: 'Depends on organizer',
  },
  {
    id: 13,
    title: 'Student Innovation Competition',
    category: 'Competitions',
    field: 'Technology and Innovation',
    level: 'Eligible Student Teams',
    location: 'Pakistan / International',
    format: 'Online / On-site',
    summary:
      'Present innovative ideas, prototypes and solutions to real-world problems.',
    description:
      'Participants develop ideas, create prototypes and present solutions according to competition rules.',
    eligibility:
      'Age, education, team size, location and project requirements depend on the organizer.',
    skills: ['Ideation', 'Prototyping', 'Presentation', 'Teamwork'],
    benefits: [
      'Showcase innovation',
      'Build teamwork',
      'Present projects',
    ],
    deadline: 'Varies by competition',
  },
  {
    id: 14,
    title: 'Technology Hackathons',
    category: 'Competitions',
    field: 'Software and Product Development',
    level: 'Eligible Individual or Team',
    location: 'Pakistan / Worldwide',
    format: 'Online / On-site',
    summary:
      'Build prototypes and solve technical challenges within a limited time.',
    description:
      'Hackathons may involve software development, design, research, pitching and product demonstrations.',
    eligibility:
      'Some events welcome beginners; others require particular skills, team structures or project submissions.',
    skills: ['Coding', 'Problem Solving', 'Prototyping', 'Pitching'],
    benefits: [
      'Rapid product development',
      'Team collaboration',
      'Portfolio projects',
    ],
    deadline: 'Varies by event',
  },
  {
    id: 15,
    title: 'UI/UX Design Internship',
    category: 'Internships',
    field: 'Product and Interface Design',
    level: 'Student / Graduate Internship',
    location: 'Pakistan / Worldwide',
    format: 'Remote / Hybrid',
    summary:
      'Explore user research, wireframing, prototyping and digital product design.',
    description:
      'Design interns may help create user flows, prototypes and interfaces while collaborating with developers and product teams.',
    eligibility:
      'Design fundamentals and a portfolio or sample projects are helpful. Tool requirements vary by provider.',
    skills: ['Figma', 'Wireframing', 'Prototyping', 'User Research'],
    benefits: [
      'Design portfolio',
      'User-centered design',
      'Product team experience',
    ],
    deadline: 'Depends on provider',
  },
  {
    id: 16,
    title: 'Digital Marketing Executive',
    category: 'Jobs',
    field: 'Digital Marketing',
    level: 'Entry-Level Marketing Role',
    location: 'Pakistan / Worldwide',
    format: 'Remote / Hybrid / On-site',
    summary:
      'Explore roles in digital campaigns, content strategy and audience engagement.',
    description:
      'Digital marketing teams plan campaigns, publish content, study audience behavior and measure campaign performance.',
    eligibility:
      'Communication, creativity and analytical thinking are valuable. Some employers require experience with SEO or advertising platforms.',
    skills: ['SEO', 'Content Strategy', 'Analytics', 'Social Media'],
    benefits: [
      'Campaign experience',
      'Marketing analytics',
      'Professional portfolio',
    ],
    deadline: 'Depends on employer',
  },
  {
    id: 17,
    title: 'Entrepreneurship Fellowship',
    category: 'Fellowships',
    field: 'Startups and Entrepreneurship',
    level: 'Aspiring Entrepreneurs',
    location: 'Pakistan / International',
    format: 'Program-Dependent',
    summary:
      'Explore programs that help founders develop ideas, business skills and networks.',
    description:
      'Entrepreneurship fellowships may provide mentoring, structured learning, peer collaboration and startup development support.',
    eligibility:
      'Some programs accept early ideas; others require a prototype, business plan or established startup.',
    skills: ['Business Planning', 'Market Research', 'Pitching', 'Networking'],
    benefits: [
      'Idea validation',
      'Business development',
      'Mentor connections',
    ],
    deadline: 'Varies by program',
  },
  {
    id: 18,
    title: 'Open-Source Contribution Programs',
    category: 'Internships',
    field: 'Software Engineering',
    level: 'Beginner-Friendly to Advanced',
    location: 'Worldwide',
    format: 'Remote',
    summary:
      'Build a public portfolio by contributing to real software projects.',
    description:
      'Contributors improve code, fix issues, write documentation and collaborate with open-source communities. Some programs provide formal mentorship.',
    eligibility:
      'Beginners can start with documentation or suitable starter issues. Coding and Git skills depend on the contribution.',
    skills: ['Git', 'GitHub', 'Programming', 'Documentation'],
    benefits: [
      'Public portfolio',
      'Collaborative development',
      'Project experience',
    ],
    deadline: 'Varies by project',
  },
]
