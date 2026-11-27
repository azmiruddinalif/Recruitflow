import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AnalyticsService } from './analytics.service';

describe('AnalyticsService — Complete 9-Report Calculations against Deterministic Fixtures', () => {
  let prismaMock: any;
  let service: AnalyticsService;

  beforeEach(() => {
    const jobsFixture = [
      {
        id: 'job_eng_1',
        title: 'Principal Distributed Systems Engineer',
        department: 'Engineering',
        status: 'PUBLISHED',
        openingsCount: 2,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        publishedAt: new Date('2026-01-02T00:00:00Z'),
        closedAt: null,
      },
      {
        id: 'job_ai_1',
        title: 'Staff AI Research Engineer',
        department: 'AI & Data Science',
        status: 'PUBLISHED',
        openingsCount: 1,
        createdAt: new Date('2026-01-10T00:00:00Z'),
        publishedAt: new Date('2026-01-10T00:00:00Z'),
        closedAt: null,
      },
    ];

    const applicationsFixture = [
      {
        id: 'app_1',
        jobId: 'job_eng_1',
        candidateId: 'cand_1',
        status: 'HIRED',
        source: 'LINKEDIN',
        matchScore: 95,
        overallRating: 4.8,
        rejectionReason: null,
        assignedRecruiterId: 'rec_1',
        appliedAt: new Date('2026-01-05T00:00:00Z'),
        hiredAt: new Date('2026-01-15T00:00:00Z'), // 10 days to hire
        rejectedAt: null,
        updatedAt: new Date('2026-01-15T00:00:00Z'),
        job: { id: 'job_eng_1', title: 'Principal Distributed Systems Engineer', department: 'Engineering' },
        assignedRecruiter: { id: 'rec_1', name: 'Jordan Rivera', email: 'jordan@recruitflow.io' },
      },
      {
        id: 'app_2',
        jobId: 'job_eng_1',
        candidateId: 'cand_2',
        status: 'INTERVIEW',
        source: 'REFERRAL',
        matchScore: 88,
        overallRating: 4.2,
        rejectionReason: null,
        assignedRecruiterId: 'rec_1',
        appliedAt: new Date('2026-01-08T00:00:00Z'),
        hiredAt: null,
        rejectedAt: null,
        updatedAt: new Date('2026-01-18T00:00:00Z'),
        job: { id: 'job_eng_1', title: 'Principal Distributed Systems Engineer', department: 'Engineering' },
        assignedRecruiter: { id: 'rec_1', name: 'Jordan Rivera', email: 'jordan@recruitflow.io' },
      },
      {
        id: 'app_3',
        jobId: 'job_ai_1',
        candidateId: 'cand_3',
        status: 'HIRED',
        source: 'LINKEDIN',
        matchScore: 92,
        overallRating: 4.9,
        rejectionReason: null,
        assignedRecruiterId: 'rec_2',
        appliedAt: new Date('2026-01-12T00:00:00Z'),
        hiredAt: new Date('2026-02-01T00:00:00Z'), // 20 days to hire
        rejectedAt: null,
        updatedAt: new Date('2026-02-01T00:00:00Z'),
        job: { id: 'job_ai_1', title: 'Staff AI Research Engineer', department: 'AI & Data Science' },
        assignedRecruiter: { id: 'rec_2', name: 'Elena Rostova', email: 'elena@recruitflow.io' },
      },
      {
        id: 'app_4',
        jobId: 'job_ai_1',
        candidateId: 'cand_4',
        status: 'REJECTED',
        source: 'DIRECT_APPLY',
        matchScore: 54,
        overallRating: 2.5,
        rejectionReason: 'Salary Expectation Mismatch',
        assignedRecruiterId: 'rec_2',
        appliedAt: new Date('2026-01-14T00:00:00Z'),
        hiredAt: null,
        rejectedAt: new Date('2026-01-19T00:00:00Z'),
        updatedAt: new Date('2026-01-19T00:00:00Z'),
        job: { id: 'job_ai_1', title: 'Staff AI Research Engineer', department: 'AI & Data Science' },
        assignedRecruiter: { id: 'rec_2', name: 'Elena Rostova', email: 'elena@recruitflow.io' },
      },
    ];

    const interviewsFixture = [
      {
        id: 'iv_1',
        applicationId: 'app_1',
        status: 'COMPLETED',
        type: 'TECHNICAL',
        scheduledAt: new Date('2026-01-10T15:00:00Z'),
        scheduledById: 'rec_1',
      },
      {
        id: 'iv_2',
        applicationId: 'app_2',
        status: 'SCHEDULED',
        type: 'VIDEO',
        scheduledAt: new Date('2026-02-20T15:00:00Z'),
        scheduledById: 'rec_1',
      },
      {
        id: 'iv_3',
        applicationId: 'app_3',
        status: 'COMPLETED',
        type: 'PANEL',
        scheduledAt: new Date('2026-01-22T15:00:00Z'),
        scheduledById: 'rec_2',
      },
    ];

    const feedbacksFixture = [
      {
        overallRating: 5,
        technicalScore: 5,
        communicationScore: 5,
        problemSolvingScore: 5,
        cultureFitScore: 5,
        recommendation: 'STRONG_HIRE',
      },
      {
        overallRating: 4,
        technicalScore: 4,
        communicationScore: 4,
        problemSolvingScore: 4,
        cultureFitScore: 4,
        recommendation: 'HIRE',
      },
    ];

    const membersFixture = [
      {
        user: { id: 'rec_1', name: 'Jordan Rivera', email: 'jordan@recruitflow.io' },
      },
      {
        user: { id: 'rec_2', name: 'Elena Rostova', email: 'elena@recruitflow.io' },
      },
    ];

    prismaMock = {
      job: {
        findMany: vi.fn().mockResolvedValue(jobsFixture),
        count: vi.fn().mockResolvedValue(2),
      },
      jobApplication: {
        findMany: vi.fn().mockResolvedValue(applicationsFixture),
        count: vi.fn().mockResolvedValue(4),
        groupBy: vi.fn().mockResolvedValue([
          { status: 'HIRED', _count: { _all: 2 } },
          { status: 'INTERVIEW', _count: { _all: 1 } },
          { status: 'REJECTED', _count: { _all: 1 } },
        ]),
      },
      interview: {
        findMany: vi.fn().mockResolvedValue(interviewsFixture),
        count: vi.fn().mockResolvedValue(1),
      },
      interviewFeedback: {
        findMany: vi.fn().mockResolvedValue(feedbacksFixture),
      },
      organizationMember: {
        findMany: vi.fn().mockResolvedValue(membersFixture),
      },
      candidate: {
        count: vi.fn().mockResolvedValue(4),
      },
      activityLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };

    service = new AnalyticsService(prismaMock);
  });

  it('computes all 9 recruitment analytics reports accurately from database fixtures', async () => {
    const reports = await service.getDetailedReports('org_1', { range: '1y' });

    // 1. Application volume
    expect(reports.applicationVolume).toHaveLength(1);
    expect(reports.applicationVolume[0]).toMatchObject({
      period: '2026-01',
      applications: 4,
      hired: 2,
      rejected: 1,
    });

    // 2. Candidate source effectiveness
    const linkedin = reports.candidateSource.find((s) => s.source === 'LINKEDIN');
    expect(linkedin).toMatchObject({
      source: 'LINKEDIN',
      applications: 2,
      hired: 2,
      sharePct: 50,
      hireConversionPct: 100,
      avgMatchScore: 94,
    });

    // 3. Recruitment funnel
    const hiredStage = reports.recruitmentFunnel.find((f) => f.status === 'HIRED');
    expect(hiredStage?.count).toBe(2);
    expect(hiredStage?.percentage).toBe(50);

    // 4. Time to hire (10 days and 20 days -> avg 15, min 10, max 20)
    expect(reports.timeToHire).toMatchObject({
      averageDays: 15,
      minDays: 10,
      maxDays: 20,
      sampleSize: 2,
    });
    expect(reports.timeToHire.byDepartment).toEqual(
      expect.arrayContaining([
        { department: 'Engineering', averageDays: 10, hiresCount: 1 },
        { department: 'AI & Data Science', averageDays: 20, hiresCount: 1 },
      ]),
    );

    // 5. Job performance
    const engJob = reports.jobPerformance.find((j) => j.jobId === 'job_eng_1');
    expect(engJob).toMatchObject({
      applicationsCount: 2,
      hiredCount: 1,
      fillRatePct: 50,
      hireConversionPct: 50,
    });

    // 6. Recruiter performance
    const jordan = reports.recruiterPerformance.find((r) => r.recruiterId === 'rec_1');
    expect(jordan).toMatchObject({
      recruiterName: 'Jordan Rivera',
      applicationsManaged: 2,
      interviewsScheduled: 2,
      hiresClosed: 1,
      hireConversionPct: 50,
      avgTimeToHireDays: 10,
    });

    // 7. Interview performance
    expect(reports.interviewPerformance).toMatchObject({
      totalInterviews: 3,
      completedCount: 2,
      scheduledCount: 1,
      completionRatePct: 67,
      averageOverallRating: 4.5,
    });

    // 8. Hiring conversion
    expect(reports.hiringConversion).toMatchObject({
      totalApplications: 4,
      shortlistedReached: 3,
      interviewReached: 3,
      offerReached: 2,
      hiredReached: 2,
      overallHireRatePct: 50,
    });

    // 9. Rejection analysis
    expect(reports.rejectionAnalysis).toMatchObject({
      totalRejected: 1,
      overallRejectionRatePct: 25,
      byReason: [{ reason: 'Salary Expectation Mismatch', count: 1, percentage: 100 }],
    });
  });

  it('exports RFC-4180 CSV containing all report sections', async () => {
    const csv = await service.exportReportsCsv('org_1');
    expect(csv).toContain('SECTION,METRIC_OR_DIMENSION,VALUE_1,VALUE_2,VALUE_3,VALUE_4');
    expect(csv).toContain('"Hiring Conversion"');
    expect(csv).toContain('"Time to Hire"');
    expect(csv).toContain('"Candidate Source","LINKEDIN"');
    expect(csv).toContain('"Recruiter Performance","Jordan Rivera"');
    expect(csv).toContain('"Rejection Analysis","Salary Expectation Mismatch"');
  });
});
