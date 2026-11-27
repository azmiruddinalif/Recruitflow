import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { APPLICATION_PIPELINE_STAGES } from '@recruitflow/shared';
import type { DashboardMetrics } from '@recruitflow/types';
import { PrismaService } from '../../database/prisma.service';

export interface AnalyticsFilterQuery {
  range?: string;
  from?: string;
  to?: string;
  jobId?: string;
  department?: string;
  recruiterId?: string;
}

const STAGE_PROGRESS_RANK: Record<string, number> = {
  NEW: 0,
  SCREENING: 1,
  SHORTLISTED: 2,
  INTERVIEW: 3,
  ASSESSMENT: 4,
  OFFER: 5,
  HIRED: 6,
  REJECTED: -1,
  WITHDRAWN: -2,
};

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  resolveDateWindow(range?: string, from?: string, to?: string): { gte?: Date; lte?: Date } {
    const now = new Date();
    if (range === '7d') {
      return { gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000), lte: now };
    }
    if (range === '30d') {
      return { gte: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000), lte: now };
    }
    if (range === '90d') {
      return { gte: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000), lte: now };
    }
    if (range === '1y') {
      return { gte: new Date(now.getFullYear(), 0, 1), lte: now };
    }
    if (range === 'custom' && (from || to)) {
      return {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(to) } : {}),
      };
    }
    if (from || to) {
      return {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(to) } : {}),
      };
    }
    return {};
  }

  private buildApplicationWhere(
    organizationId: string,
    filters?: AnalyticsFilterQuery,
  ): Prisma.JobApplicationWhereInput {
    const dateFilter = this.resolveDateWindow(filters?.range, filters?.from, filters?.to);
    const hasWindow = Boolean(dateFilter.gte || dateFilter.lte);

    const where: Prisma.JobApplicationWhereInput = {
      organizationId,
      deletedAt: null,
      ...(hasWindow ? { appliedAt: dateFilter } : {}),
      ...(filters?.jobId ? { jobId: filters.jobId } : {}),
      ...(filters?.recruiterId ? { assignedRecruiterId: filters.recruiterId } : {}),
      ...(filters?.department ? { job: { department: filters.department } } : {}),
    };

    return where;
  }

  async getDashboardMetrics(
    organizationId: string,
    range?: string,
    from?: string,
    to?: string,
    filters?: Omit<AnalyticsFilterQuery, 'range' | 'from' | 'to'>,
  ): Promise<DashboardMetrics> {
    const dateFilter = this.resolveDateWindow(range, from, to);
    const hasWindow = Boolean(dateFilter.gte || dateFilter.lte);
    const appWhere = this.buildApplicationWhere(organizationId, {
      range,
      from,
      to,
      ...filters,
    });

    const [
      totalCandidates,
      activeJobs,
      totalApplications,
      scheduledInterviews,
      hiredCandidates,
      rejectedApplications,
      stageGroupings,
      upcomingInterviewsRaw,
      recentActivitiesRaw,
    ] = await Promise.all([
      this.prisma.candidate.count({
        where: {
          organizationId,
          deletedAt: null,
          ...(hasWindow ? { createdAt: dateFilter } : {}),
        },
      }),
      this.prisma.job.count({
        where: {
          organizationId,
          status: 'PUBLISHED',
          deletedAt: null,
          ...(filters?.jobId ? { id: filters.jobId } : {}),
          ...(filters?.department ? { department: filters.department } : {}),
          ...(hasWindow ? { createdAt: dateFilter } : {}),
        },
      }),
      this.prisma.jobApplication.count({
        where: appWhere,
      }),
      this.prisma.interview.count({
        where: {
          organizationId,
          status: { in: ['SCHEDULED', 'RESCHEDULED'] },
          ...(filters?.jobId ? { application: { jobId: filters.jobId } } : {}),
          ...(hasWindow ? { scheduledAt: dateFilter } : { scheduledAt: { gte: new Date() } }),
        },
      }),
      this.prisma.jobApplication.count({
        where: {
          ...appWhere,
          status: 'HIRED',
        },
      }),
      this.prisma.jobApplication.count({
        where: {
          ...appWhere,
          status: 'REJECTED',
        },
      }),
      this.prisma.jobApplication.groupBy({
        by: ['status'],
        where: appWhere,
        _count: { _all: true },
      }),
      this.prisma.interview.findMany({
        where: {
          organizationId,
          status: { in: ['SCHEDULED', 'RESCHEDULED'] },
          ...(filters?.jobId ? { application: { jobId: filters.jobId } } : {}),
        },
        include: {
          application: {
            include: {
              candidate: { select: { fullName: true } },
              job: { select: { title: true } },
            },
          },
        },
        orderBy: { scheduledAt: 'asc' },
        take: 6,
      }),
      this.prisma.activityLog.findMany({
        where: {
          organizationId,
          ...(hasWindow ? { createdAt: dateFilter } : {}),
        },
        include: { actor: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const hiringTrends = await this.getMonthlyHiringTrends(organizationId, filters);

    const funnel = APPLICATION_PIPELINE_STAGES.map((stage) => {
      const found = stageGroupings.find((g) => g.status === stage.status);
      const count = found?._count._all ?? 0;
      return {
        status: stage.status,
        count,
        percentage: totalApplications > 0 ? Math.round((count / totalApplications) * 100) : 0,
      };
    });

    return {
      totalCandidates,
      activeJobs,
      totalApplications,
      scheduledInterviews,
      hiredCandidates,
      rejectedApplications,
      funnel,
      hiringTrends,
      upcomingInterviews: upcomingInterviewsRaw.map((item) => ({
        id: item.id,
        title: item.title,
        scheduledAt: item.scheduledAt.toISOString(),
        type: item.type,
        candidateName: item.application.candidate.fullName,
        jobTitle: item.application.job.title,
      })),
      recentActivities: recentActivitiesRaw.map((log) => ({
        id: log.id,
        action: log.action,
        description: log.description,
        actorName: log.actor?.name ?? 'System',
        createdAt: log.createdAt.toISOString(),
      })),
    };
  }

  private async getMonthlyHiringTrends(
    organizationId: string,
    filters?: Omit<AnalyticsFilterQuery, 'range' | 'from' | 'to'>,
  ) {
    const now = new Date();
    const months: Array<{ key: string; label: string; start: Date; end: Date }> = [];
    for (let i = 5; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      months.push({
        key: `${start.getFullYear()}-${start.getMonth()}`,
        label: start.toLocaleString('en-US', { month: 'short' }),
        start,
        end,
      });
    }
    const windowStart = months[0].start;
    const windowEnd = months[months.length - 1].end;

    const baseAppWhere: Prisma.JobApplicationWhereInput = {
      organizationId,
      deletedAt: null,
      ...(filters?.jobId ? { jobId: filters.jobId } : {}),
      ...(filters?.recruiterId ? { assignedRecruiterId: filters.recruiterId } : {}),
      ...(filters?.department ? { job: { department: filters.department } } : {}),
    };

    const [applications, interviews, hires] = await Promise.all([
      this.prisma.jobApplication.findMany({
        where: { ...baseAppWhere, appliedAt: { gte: windowStart, lt: windowEnd } },
        select: { appliedAt: true },
      }),
      this.prisma.interview.findMany({
        where: {
          organizationId,
          scheduledAt: { gte: windowStart, lt: windowEnd },
          ...(filters?.jobId ? { application: { jobId: filters.jobId } } : {}),
        },
        select: { scheduledAt: true },
      }),
      this.prisma.jobApplication.findMany({
        where: {
          ...baseAppWhere,
          status: 'HIRED',
          hiredAt: { gte: windowStart, lt: windowEnd },
        },
        select: { hiredAt: true },
      }),
    ]);

    const monthKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}`;

    return months.map(({ key, label }) => ({
      month: label,
      applications: applications.filter((a) => monthKey(a.appliedAt) === key).length,
      interviews: interviews.filter((i) => monthKey(i.scheduledAt) === key).length,
      hired: hires.filter((h) => h.hiredAt && monthKey(h.hiredAt) === key).length,
    }));
  }

  /**
   * Computes all 9 required recruitment analytics & conversion reports from live PostgreSQL records:
   * 1. Application Volume
   * 2. Candidate Source Effectiveness
   * 3. Recruitment Funnel & Drop-off
   * 4. Time to Hire (Avg, Median, Min, Max, by Department & Job)
   * 5. Job Performance
   * 6. Recruiter Performance
   * 7. Interview & Scorecard Performance
   * 8. Hiring Conversion Ratios
   * 9. Rejection Analysis
   */
  async getDetailedReports(organizationId: string, filters?: AnalyticsFilterQuery) {
    const appWhere = this.buildApplicationWhere(organizationId, filters);
    const dateFilter = this.resolveDateWindow(filters?.range, filters?.from, filters?.to);
    const hasWindow = Boolean(dateFilter.gte || dateFilter.lte);

    const [
      jobs,
      applications,
      interviews,
      feedbacks,
      members,
    ] = await Promise.all([
      this.prisma.job.findMany({
        where: {
          organizationId,
          deletedAt: null,
          ...(filters?.jobId ? { id: filters.jobId } : {}),
          ...(filters?.department ? { department: filters.department } : {}),
        },
        select: {
          id: true,
          title: true,
          department: true,
          status: true,
          openingsCount: true,
          createdAt: true,
          publishedAt: true,
          closedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.jobApplication.findMany({
        where: appWhere,
        select: {
          id: true,
          jobId: true,
          candidateId: true,
          status: true,
          source: true,
          matchScore: true,
          overallRating: true,
          rejectionReason: true,
          assignedRecruiterId: true,
          appliedAt: true,
          hiredAt: true,
          rejectedAt: true,
          updatedAt: true,
          job: {
            select: {
              id: true,
              title: true,
              department: true,
            },
          },
          assignedRecruiter: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      }),
      this.prisma.interview.findMany({
        where: {
          organizationId,
          ...(hasWindow ? { scheduledAt: dateFilter } : {}),
          ...(filters?.jobId ? { application: { jobId: filters.jobId } } : {}),
          ...(filters?.department ? { application: { job: { department: filters.department } } } : {}),
        },
        select: {
          id: true,
          applicationId: true,
          status: true,
          type: true,
          scheduledAt: true,
          scheduledById: true,
        },
      }),
      this.prisma.interviewFeedback.findMany({
        where: {
          interview: {
            organizationId,
            ...(hasWindow ? { scheduledAt: dateFilter } : {}),
            ...(filters?.jobId ? { application: { jobId: filters.jobId } } : {}),
          },
        },
        select: {
          overallRating: true,
          technicalScore: true,
          communicationScore: true,
          problemSolvingScore: true,
          cultureFitScore: true,
          recommendation: true,
        },
      }),
      this.prisma.organizationMember.findMany({
        where: {
          organizationId,
          isActive: true,
          roleCode: { in: ['ORG_ADMIN', 'HIRING_MANAGER', 'RECRUITER'] },
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      }),
    ]);

    const totalApps = applications.length;

    // -------------------------------------------------------------------------
    // 1. APPLICATION VOLUME REPORT
    // -------------------------------------------------------------------------
    const volumeByMonthMap = new Map<
      string,
      { period: string; applications: number; interviews: number; offers: number; hired: number; rejected: number }
    >();
    for (const app of applications) {
      const d = app.appliedAt;
      const periodKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const current = volumeByMonthMap.get(periodKey) ?? {
        period: periodKey,
        applications: 0,
        interviews: 0,
        offers: 0,
        hired: 0,
        rejected: 0,
      };
      current.applications += 1;
      if (['INTERVIEW', 'ASSESSMENT', 'OFFER', 'HIRED'].includes(app.status)) {
        current.interviews += 1;
      }
      if (['OFFER', 'HIRED'].includes(app.status)) {
        current.offers += 1;
      }
      if (app.status === 'HIRED') {
        current.hired += 1;
      }
      if (app.status === 'REJECTED') {
        current.rejected += 1;
      }
      volumeByMonthMap.set(periodKey, current);
    }
    const applicationVolume = Array.from(volumeByMonthMap.values()).sort((a, b) =>
      a.period.localeCompare(b.period),
    );

    // -------------------------------------------------------------------------
    // 2. CANDIDATE SOURCE REPORT
    // -------------------------------------------------------------------------
    const sourceMap = new Map<
      string,
      {
        source: string;
        applications: number;
        shortlisted: number;
        interviewed: number;
        offered: number;
        hired: number;
        rejected: number;
        matchScoreSum: number;
        matchScoreCount: number;
      }
    >();

    for (const app of applications) {
      const entry = sourceMap.get(app.source) ?? {
        source: app.source,
        applications: 0,
        shortlisted: 0,
        interviewed: 0,
        offered: 0,
        hired: 0,
        rejected: 0,
        matchScoreSum: 0,
        matchScoreCount: 0,
      };
      entry.applications += 1;
      const rank = STAGE_PROGRESS_RANK[app.status] ?? 0;
      if (rank >= STAGE_PROGRESS_RANK.SHORTLISTED) entry.shortlisted += 1;
      if (rank >= STAGE_PROGRESS_RANK.INTERVIEW) entry.interviewed += 1;
      if (rank >= STAGE_PROGRESS_RANK.OFFER) entry.offered += 1;
      if (app.status === 'HIRED') entry.hired += 1;
      if (app.status === 'REJECTED') entry.rejected += 1;
      if (typeof app.matchScore === 'number') {
        entry.matchScoreSum += app.matchScore;
        entry.matchScoreCount += 1;
      }
      sourceMap.set(app.source, entry);
    }

    const candidateSourceReport = Array.from(sourceMap.values())
      .map((s) => ({
        source: s.source,
        applications: s.applications,
        shortlisted: s.shortlisted,
        interviewed: s.interviewed,
        offered: s.offered,
        hired: s.hired,
        rejected: s.rejected,
        sharePct: totalApps > 0 ? Math.round((s.applications / totalApps) * 100) : 0,
        hireConversionPct:
          s.applications > 0 ? Math.round((s.hired / s.applications) * 100) : 0,
        avgMatchScore:
          s.matchScoreCount > 0 ? Math.round(s.matchScoreSum / s.matchScoreCount) : null,
      }))
      .sort((a, b) => b.applications - a.applications);

    // -------------------------------------------------------------------------
    // 3. RECRUITMENT FUNNEL REPORT
    // -------------------------------------------------------------------------
    const recruitmentFunnel = APPLICATION_PIPELINE_STAGES.map((stage, idx) => {
      const directCount = applications.filter((a) => a.status === stage.status).length;
      const stageRank = STAGE_PROGRESS_RANK[stage.status] ?? -1;
      const cumulativeReached =
        stageRank >= 0
          ? applications.filter((a) => (STAGE_PROGRESS_RANK[a.status] ?? -1) >= stageRank).length
          : directCount;

      const prevStage = idx > 0 ? APPLICATION_PIPELINE_STAGES[idx - 1] : null;
      const prevRank = prevStage ? (STAGE_PROGRESS_RANK[prevStage.status] ?? -1) : -1;
      const prevCumulative =
        prevRank >= 0
          ? applications.filter((a) => (STAGE_PROGRESS_RANK[a.status] ?? -1) >= prevRank).length
          : totalApps;

      const stageToStageConversionPct =
        stageRank >= 0 && prevCumulative > 0
          ? Math.round((cumulativeReached / prevCumulative) * 100)
          : totalApps > 0
            ? Math.round((directCount / totalApps) * 100)
            : 0;

      return {
        status: stage.status,
        label: stage.label,
        count: directCount,
        cumulativeReachedCount: cumulativeReached,
        percentage: totalApps > 0 ? Math.round((directCount / totalApps) * 100) : 0,
        stageToStageConversionPct,
        dropOffPct: Math.max(0, 100 - stageToStageConversionPct),
      };
    });

    // -------------------------------------------------------------------------
    // 4. TIME TO HIRE REPORT
    // -------------------------------------------------------------------------
    const hiredApps = applications.filter((a) => a.status === 'HIRED');
    const durationsDays = hiredApps.map((app) => {
      const endTs = (app.hiredAt ?? app.updatedAt).getTime();
      const diffDays = (endTs - app.appliedAt.getTime()) / (1000 * 60 * 60 * 24);
      return Math.max(1, Math.round(diffDays));
    });

    const sortedDurations = [...durationsDays].sort((a, b) => a - b);
    const avgTimeToHireDays =
      sortedDurations.length > 0
        ? Math.round(sortedDurations.reduce((sum, d) => sum + d, 0) / sortedDurations.length)
        : 0;
    const medianTimeToHireDays =
      sortedDurations.length > 0
        ? sortedDurations[Math.floor(sortedDurations.length / 2)]
        : 0;
    const minTimeToHireDays = sortedDurations.length > 0 ? sortedDurations[0] : 0;
    const maxTimeToHireDays =
      sortedDurations.length > 0 ? sortedDurations[sortedDurations.length - 1] : 0;

    const deptDurationMap = new Map<string, number[]>();
    for (const app of hiredApps) {
      const dept = app.job?.department ?? 'General';
      const endTs = (app.hiredAt ?? app.updatedAt).getTime();
      const days = Math.max(1, Math.round((endTs - app.appliedAt.getTime()) / (1000 * 60 * 60 * 24)));
      const list = deptDurationMap.get(dept) ?? [];
      list.push(days);
      deptDurationMap.set(dept, list);
    }

    const timeToHire = {
      averageDays: avgTimeToHireDays,
      medianDays: medianTimeToHireDays,
      minDays: minTimeToHireDays,
      maxDays: maxTimeToHireDays,
      sampleSize: hiredApps.length,
      byDepartment: Array.from(deptDurationMap.entries()).map(([department, list]) => ({
        department,
        averageDays: Math.round(list.reduce((s, d) => s + d, 0) / list.length),
        hiresCount: list.length,
      })),
    };

    // -------------------------------------------------------------------------
    // 5. JOB PERFORMANCE REPORT
    // -------------------------------------------------------------------------
    const nowMs = Date.now();
    const jobPerformance = jobs.map((job) => {
      const jobApps = applications.filter((a) => a.jobId === job.id);
      const shortlistedCount = jobApps.filter(
        (a) => (STAGE_PROGRESS_RANK[a.status] ?? -1) >= STAGE_PROGRESS_RANK.SHORTLISTED,
      ).length;
      const interviewCount = jobApps.filter(
        (a) => (STAGE_PROGRESS_RANK[a.status] ?? -1) >= STAGE_PROGRESS_RANK.INTERVIEW,
      ).length;
      const offerCount = jobApps.filter(
        (a) => (STAGE_PROGRESS_RANK[a.status] ?? -1) >= STAGE_PROGRESS_RANK.OFFER,
      ).length;
      const hiredCount = jobApps.filter((a) => a.status === 'HIRED').length;
      const rejectedCount = jobApps.filter((a) => a.status === 'REJECTED').length;
      const startRef = job.publishedAt ?? job.createdAt;
      const endRef = job.closedAt ?? new Date(nowMs);
      const openDays = Math.max(
        1,
        Math.round((endRef.getTime() - startRef.getTime()) / (1000 * 60 * 60 * 24)),
      );

      return {
        jobId: job.id,
        title: job.title,
        department: job.department,
        status: job.status,
        openingsCount: job.openingsCount,
        openDays,
        applicationsCount: jobApps.length,
        shortlistedCount,
        interviewCount,
        offerCount,
        hiredCount,
        rejectedCount,
        fillRatePct:
          job.openingsCount > 0 ? Math.min(100, Math.round((hiredCount / job.openingsCount) * 100)) : 0,
        hireConversionPct:
          jobApps.length > 0 ? Math.round((hiredCount / jobApps.length) * 100) : 0,
      };
    });

    // -------------------------------------------------------------------------
    // 6. RECRUITER PERFORMANCE REPORT
    // -------------------------------------------------------------------------
    const recruiterMap = new Map<
      string,
      {
        recruiterId: string;
        recruiterName: string;
        email: string;
        applicationsManaged: number;
        shortlistedCount: number;
        interviewsScheduled: number;
        offersExtended: number;
        hiresClosed: number;
        rejectedCount: number;
        hireDurations: number[];
      }
    >();

    for (const m of members) {
      recruiterMap.set(m.user.id, {
        recruiterId: m.user.id,
        recruiterName: m.user.name,
        email: m.user.email,
        applicationsManaged: 0,
        shortlistedCount: 0,
        interviewsScheduled: 0,
        offersExtended: 0,
        hiresClosed: 0,
        rejectedCount: 0,
        hireDurations: [],
      });
    }

    for (const app of applications) {
      if (!app.assignedRecruiterId) continue;
      const rec = recruiterMap.get(app.assignedRecruiterId) ?? {
        recruiterId: app.assignedRecruiterId,
        recruiterName: app.assignedRecruiter?.name ?? 'Assigned Recruiter',
        email: app.assignedRecruiter?.email ?? '',
        applicationsManaged: 0,
        shortlistedCount: 0,
        interviewsScheduled: 0,
        offersExtended: 0,
        hiresClosed: 0,
        rejectedCount: 0,
        hireDurations: [],
      };
      rec.applicationsManaged += 1;
      const rank = STAGE_PROGRESS_RANK[app.status] ?? -1;
      if (rank >= STAGE_PROGRESS_RANK.SHORTLISTED) rec.shortlistedCount += 1;
      if (rank >= STAGE_PROGRESS_RANK.OFFER) rec.offersExtended += 1;
      if (app.status === 'HIRED') {
        rec.hiresClosed += 1;
        const endTs = (app.hiredAt ?? app.updatedAt).getTime();
        rec.hireDurations.push(
          Math.max(1, Math.round((endTs - app.appliedAt.getTime()) / (1000 * 60 * 60 * 24))),
        );
      }
      if (app.status === 'REJECTED') rec.rejectedCount += 1;
      recruiterMap.set(app.assignedRecruiterId, rec);
    }

    for (const iv of interviews) {
      if (iv.scheduledById && recruiterMap.has(iv.scheduledById)) {
        const rec = recruiterMap.get(iv.scheduledById)!;
        rec.interviewsScheduled += 1;
      }
    }

    const recruiterPerformance = Array.from(recruiterMap.values())
      .map((r) => ({
        recruiterId: r.recruiterId,
        recruiterName: r.recruiterName,
        email: r.email,
        applicationsManaged: r.applicationsManaged,
        shortlistedCount: r.shortlistedCount,
        interviewsScheduled: r.interviewsScheduled,
        offersExtended: r.offersExtended,
        hiresClosed: r.hiresClosed,
        rejectedCount: r.rejectedCount,
        hireConversionPct:
          r.applicationsManaged > 0
            ? Math.round((r.hiresClosed / r.applicationsManaged) * 100)
            : 0,
        avgTimeToHireDays:
          r.hireDurations.length > 0
            ? Math.round(r.hireDurations.reduce((s, d) => s + d, 0) / r.hireDurations.length)
            : null,
      }))
      .sort((a, b) => b.applicationsManaged - a.applicationsManaged);

    // -------------------------------------------------------------------------
    // 7. INTERVIEW PERFORMANCE REPORT
    // -------------------------------------------------------------------------
    const interviewStatusMap = new Map<string, number>();
    for (const iv of interviews) {
      interviewStatusMap.set(iv.status, (interviewStatusMap.get(iv.status) ?? 0) + 1);
    }
    const totalInterviews = interviews.length;
    const completedInterviewsCount = interviewStatusMap.get('COMPLETED') ?? 0;
    const scheduledInterviewsCount = interviewStatusMap.get('SCHEDULED') ?? 0;
    const rescheduledInterviewsCount = interviewStatusMap.get('RESCHEDULED') ?? 0;
    const canceledInterviewsCount = interviewStatusMap.get('CANCELED') ?? 0;
    const noShowInterviewsCount = interviewStatusMap.get('NO_SHOW') ?? 0;

    const avgRating =
      feedbacks.length > 0
        ? Math.round(
            (feedbacks.reduce((s, f) => s + f.overallRating, 0) / feedbacks.length) * 10,
          ) / 10
        : null;

    const recommendationCounts = new Map<string, number>();
    for (const fb of feedbacks) {
      recommendationCounts.set(
        fb.recommendation,
        (recommendationCounts.get(fb.recommendation) ?? 0) + 1,
      );
    }

    const interviewPerformance = {
      totalInterviews,
      scheduledCount: scheduledInterviewsCount,
      rescheduledCount: rescheduledInterviewsCount,
      completedCount: completedInterviewsCount,
      canceledCount: canceledInterviewsCount,
      noShowCount: noShowInterviewsCount,
      completionRatePct:
        totalInterviews > 0 ? Math.round((completedInterviewsCount / totalInterviews) * 100) : 0,
      averageOverallRating: avgRating,
      feedbackCount: feedbacks.length,
      recommendations: Array.from(recommendationCounts.entries()).map(([recommendation, count]) => ({
        recommendation,
        count,
        percentage: feedbacks.length > 0 ? Math.round((count / feedbacks.length) * 100) : 0,
      })),
    };

    // -------------------------------------------------------------------------
    // 8. HIRING CONVERSION REPORT
    // -------------------------------------------------------------------------
    const shortlistedReached = applications.filter(
      (a) => (STAGE_PROGRESS_RANK[a.status] ?? -1) >= STAGE_PROGRESS_RANK.SHORTLISTED,
    ).length;
    const interviewReached = applications.filter(
      (a) => (STAGE_PROGRESS_RANK[a.status] ?? -1) >= STAGE_PROGRESS_RANK.INTERVIEW,
    ).length;
    const offerReached = applications.filter(
      (a) => (STAGE_PROGRESS_RANK[a.status] ?? -1) >= STAGE_PROGRESS_RANK.OFFER,
    ).length;
    const hiredReached = hiredApps.length;

    const hiringConversion = {
      totalApplications: totalApps,
      shortlistedReached,
      interviewReached,
      offerReached,
      hiredReached,
      applicationToShortlistPct:
        totalApps > 0 ? Math.round((shortlistedReached / totalApps) * 100) : 0,
      shortlistToInterviewPct:
        shortlistedReached > 0 ? Math.round((interviewReached / shortlistedReached) * 100) : 0,
      interviewToOfferPct:
        interviewReached > 0 ? Math.round((offerReached / interviewReached) * 100) : 0,
      offerToHirePct: offerReached > 0 ? Math.round((hiredReached / offerReached) * 100) : 0,
      overallHireRatePct: totalApps > 0 ? Math.round((hiredReached / totalApps) * 100) : 0,
    };

    // -------------------------------------------------------------------------
    // 9. REJECTION ANALYSIS REPORT
    // -------------------------------------------------------------------------
    const rejectedApps = applications.filter((a) => a.status === 'REJECTED');
    const rejectionReasonMap = new Map<string, number>();
    const rejectionDeptMap = new Map<string, { rejected: number; total: number }>();

    for (const app of applications) {
      const dept = app.job?.department ?? 'General';
      const dEntry = rejectionDeptMap.get(dept) ?? { rejected: 0, total: 0 };
      dEntry.total += 1;
      if (app.status === 'REJECTED') {
        dEntry.rejected += 1;
        const reason = app.rejectionReason?.trim() || 'Requirements / Skill Mismatch';
        rejectionReasonMap.set(reason, (rejectionReasonMap.get(reason) ?? 0) + 1);
      }
      rejectionDeptMap.set(dept, dEntry);
    }

    const rejectionAnalysis = {
      totalRejected: rejectedApps.length,
      overallRejectionRatePct:
        totalApps > 0 ? Math.round((rejectedApps.length / totalApps) * 100) : 0,
      byReason: Array.from(rejectionReasonMap.entries())
        .map(([reason, count]) => ({
          reason,
          count,
          percentage:
            rejectedApps.length > 0 ? Math.round((count / rejectedApps.length) * 100) : 0,
        }))
        .sort((a, b) => b.count - a.count),
      byDepartment: Array.from(rejectionDeptMap.entries()).map(([department, counts]) => ({
        department,
        rejectedCount: counts.rejected,
        totalApplications: counts.total,
        rejectionRatePct:
          counts.total > 0 ? Math.round((counts.rejected / counts.total) * 100) : 0,
      })),
    };

    // Keep legacy properties alongside the 9 full reports for backward compatibility
    return {
      averageTimeToHireDays: avgTimeToHireDays,
      applicationsPerJob: jobPerformance.map((j) => ({
        jobId: j.jobId,
        title: j.title,
        department: j.department,
        status: j.status,
        applicationsCount: j.applicationsCount,
      })),
      sourceEffectiveness: candidateSourceReport.map((s) => ({
        source: s.source,
        applications: s.applications,
      })),
      interviewConversion: Array.from(interviewStatusMap.entries()).map(([status, count]) => ({
        status,
        count,
      })),
      // Full 9-Report Suite
      applicationVolume,
      candidateSource: candidateSourceReport,
      recruitmentFunnel,
      timeToHire,
      jobPerformance,
      recruiterPerformance,
      interviewPerformance,
      hiringConversion,
      rejectionAnalysis,
    };
  }

  /**
   * Generates a complete RFC-4180 CSV export of all 9 recruitment analytics sections.
   */
  async exportReportsCsv(organizationId: string, filters?: AnalyticsFilterQuery): Promise<string> {
    const reports = await this.getDetailedReports(organizationId, filters);
    const lines: string[] = [];

    const escapeCsv = (val: unknown) => {
      const str = val === null || val === undefined ? '' : String(val);
      return `"${str.replace(/"/g, '""')}"`;
    };

    lines.push('SECTION,METRIC_OR_DIMENSION,VALUE_1,VALUE_2,VALUE_3,VALUE_4');

    // 1. Hiring Conversion Summary
    lines.push(
      [
        'Hiring Conversion',
        'Overall Funnel',
        `Total Applications: ${reports.hiringConversion.totalApplications}`,
        `Shortlisted: ${reports.hiringConversion.shortlistedReached} (${reports.hiringConversion.applicationToShortlistPct}%)`,
        `Interviewed: ${reports.hiringConversion.interviewReached} (${reports.hiringConversion.shortlistToInterviewPct}%)`,
        `Hired: ${reports.hiringConversion.hiredReached} (${reports.hiringConversion.overallHireRatePct}%)`,
      ]
        .map(escapeCsv)
        .join(','),
    );

    // 2. Time to Hire
    lines.push(
      [
        'Time to Hire',
        'Overall Days',
        `Average: ${reports.timeToHire.averageDays}`,
        `Median: ${reports.timeToHire.medianDays}`,
        `Min: ${reports.timeToHire.minDays}`,
        `Max: ${reports.timeToHire.maxDays}`,
      ]
        .map(escapeCsv)
        .join(','),
    );

    // 3. Funnel Stages
    for (const stage of reports.recruitmentFunnel) {
      lines.push(
        [
          'Recruitment Funnel',
          stage.label,
          `Count: ${stage.count}`,
          `Share: ${stage.percentage}%`,
          `Stage Conversion: ${stage.stageToStageConversionPct}%`,
          `Drop-off: ${stage.dropOffPct}%`,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }

    // 4. Candidate Sources
    for (const src of reports.candidateSource) {
      lines.push(
        [
          'Candidate Source',
          src.source,
          `Applications: ${src.applications}`,
          `Shortlisted: ${src.shortlisted}`,
          `Hired: ${src.hired}`,
          `Conversion: ${src.hireConversionPct}%`,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }

    // 5. Job Performance
    for (const job of reports.jobPerformance) {
      lines.push(
        [
          'Job Performance',
          `${job.title} (${job.department})`,
          `Status: ${job.status}`,
          `Applications: ${job.applicationsCount}`,
          `Hired: ${job.hiredCount}/${job.openingsCount}`,
          `Conversion: ${job.hireConversionPct}%`,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }

    // 6. Recruiter Performance
    for (const rec of reports.recruiterPerformance) {
      lines.push(
        [
          'Recruiter Performance',
          rec.recruiterName,
          `Managed: ${rec.applicationsManaged}`,
          `Interviews: ${rec.interviewsScheduled}`,
          `Hires: ${rec.hiresClosed}`,
          `Conversion: ${rec.hireConversionPct}%`,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }

    // 7. Rejection Analysis
    for (const rej of reports.rejectionAnalysis.byReason) {
      lines.push(
        [
          'Rejection Analysis',
          rej.reason,
          `Count: ${rej.count}`,
          `Share: ${rej.percentage}%`,
          '',
          '',
        ]
          .map(escapeCsv)
          .join(','),
      );
    }

    return lines.join('\n');
  }
}
