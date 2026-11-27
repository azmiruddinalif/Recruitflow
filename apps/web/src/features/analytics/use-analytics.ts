'use client';

import { useQuery } from '@tanstack/react-query';
import type { DashboardMetrics } from '@recruitflow/types';
import { apiClient } from '@/lib/api-client';

export interface AnalyticsFilterParams {
  range?: '7d' | '30d' | '90d' | '1y' | 'custom';
  from?: string;
  to?: string;
  jobId?: string;
  department?: string;
  recruiterId?: string;
}

export function useDashboardMetrics(params: AnalyticsFilterParams) {
  return useQuery({
    queryKey: ['analytics', 'dashboard', params],
    queryFn: async () =>
      (
        await apiClient.get<DashboardMetrics>('/analytics/dashboard', {
          params: {
            range: params.range,
            from: params.from,
            to: params.to,
            jobId: params.jobId || undefined,
            department: params.department || undefined,
            recruiterId: params.recruiterId || undefined,
          },
        })
      ).data,
  });
}

export interface DetailedReports {
  averageTimeToHireDays: number;
  applicationsPerJob: Array<{
    jobId: string;
    title: string;
    department: string;
    status: string;
    applicationsCount: number;
  }>;
  sourceEffectiveness: Array<{ source: string; applications: number }>;
  interviewConversion: Array<{ status: string; count: number }>;
  applicationVolume?: Array<{
    period: string;
    applications: number;
    interviews: number;
    offers: number;
    hired: number;
    rejected: number;
  }>;
  candidateSource?: Array<{
    source: string;
    applications: number;
    shortlisted: number;
    interviewed: number;
    offered: number;
    hired: number;
    rejected: number;
    sharePct: number;
    hireConversionPct: number;
    avgMatchScore: number | null;
  }>;
  recruitmentFunnel?: Array<{
    status: string;
    label: string;
    count: number;
    cumulativeReachedCount: number;
    percentage: number;
    stageToStageConversionPct: number;
    dropOffPct: number;
  }>;
  timeToHire?: {
    averageDays: number;
    medianDays: number;
    minDays: number;
    maxDays: number;
    sampleSize: number;
    byDepartment: Array<{
      department: string;
      averageDays: number;
      hiresCount: number;
    }>;
  };
  jobPerformance?: Array<{
    jobId: string;
    title: string;
    department: string;
    status: string;
    openingsCount: number;
    openDays: number;
    applicationsCount: number;
    shortlistedCount: number;
    interviewCount: number;
    offerCount: number;
    hiredCount: number;
    rejectedCount: number;
    fillRatePct: number;
    hireConversionPct: number;
  }>;
  recruiterPerformance?: Array<{
    recruiterId: string;
    recruiterName: string;
    email: string;
    applicationsManaged: number;
    shortlistedCount: number;
    interviewsScheduled: number;
    offersExtended: number;
    hiresClosed: number;
    rejectedCount: number;
    hireConversionPct: number;
    avgTimeToHireDays: number | null;
  }>;
  interviewPerformance?: {
    totalInterviews: number;
    scheduledCount: number;
    rescheduledCount: number;
    completedCount: number;
    canceledCount: number;
    noShowCount: number;
    completionRatePct: number;
    averageOverallRating: number | null;
    feedbackCount: number;
    recommendations: Array<{
      recommendation: string;
      count: number;
      percentage: number;
    }>;
  };
  hiringConversion?: {
    totalApplications: number;
    shortlistedReached: number;
    interviewReached: number;
    offerReached: number;
    hiredReached: number;
    applicationToShortlistPct: number;
    shortlistToInterviewPct: number;
    interviewToOfferPct: number;
    offerToHirePct: number;
    overallHireRatePct: number;
  };
  rejectionAnalysis?: {
    totalRejected: number;
    overallRejectionRatePct: number;
    byReason: Array<{
      reason: string;
      count: number;
      percentage: number;
    }>;
    byDepartment: Array<{
      department: string;
      rejectedCount: number;
      totalApplications: number;
      rejectionRatePct: number;
    }>;
  };
}

export function useDetailedReports(params?: AnalyticsFilterParams) {
  return useQuery({
    queryKey: ['analytics', 'reports', params ?? {}],
    queryFn: async () =>
      (
        await apiClient.get<DetailedReports>('/analytics/reports', {
          params: {
            range: params?.range,
            from: params?.from,
            to: params?.to,
            jobId: params?.jobId || undefined,
            department: params?.department || undefined,
            recruiterId: params?.recruiterId || undefined,
          },
        })
      ).data,
  });
}
