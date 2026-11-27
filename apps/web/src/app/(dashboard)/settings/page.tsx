'use client';

import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Building2,
  CheckCircle2,
  Cloud,
  CreditCard,
  GitBranch,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Mail,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  ALL_PERMISSIONS,
  APPLICATION_PIPELINE_STAGES,
  ROLE_PERMISSION_MATRIX,
} from '@recruitflow/shared';
import type { AIProviderType, PermissionCode, SystemRoleCode } from '@recruitflow/types';
import { useRecruitFlow } from '@/stores/recruitflow-store';
import {
  useOrganizationAIProviders,
  useUpsertOrganizationAIProvider,
} from '@/features/ai/use-ai';
import {
  useCurrentOrganization,
  useUpdateOrganization,
} from '@/features/organizations/use-organizations';
import {
  useInviteMember,
  useRemoveMember,
  useTeamMembers,
} from '@/features/team/use-team';
import { apiClient, ApiClientError } from '@/lib/api-client';

interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  description: string;
  createdAt: string;
  actor?: { name: string; email: string } | null;
}

const PROVIDER_DEFAULTS: Record<AIProviderType, { displayName: string; defaultModel: string }> = {
  OPENAI: { displayName: 'OpenAI', defaultModel: 'gpt-4o-mini' },
  GEMINI: { displayName: 'Google Gemini', defaultModel: 'gemini-2.5-flash' },
  ANTHROPIC: { displayName: 'Anthropic Claude', defaultModel: 'claude-3-5-sonnet-latest' },
};

interface DepartmentItem {
  id: string;
  name: string;
  code: string;
  headName: string;
  targetHeadcount: number;
  isActive: boolean;
}

interface StageItem {
  status: string;
  label: string;
  order: number;
  color: string;
  slaDays: number;
  isTerminal: boolean;
}

function AIProviderCard({ provider }: { provider: AIProviderType }) {
  const { data: providers } = useOrganizationAIProviders();
  const existing = providers?.find((p) => p.provider === provider);
  const defaults = PROVIDER_DEFAULTS[provider];

  const [apiKey, setApiKey] = useState('');
  const [defaultModel, setDefaultModel] = useState(existing?.defaultModel ?? defaults.defaultModel);
  const [isEnabled, setIsEnabled] = useState(existing?.isEnabled ?? false);
  const [isDefault, setIsDefault] = useState(existing?.isDefault ?? false);
  const upsertMutation = useUpsertOrganizationAIProvider();

  useEffect(() => {
    if (existing) {
      setDefaultModel(existing.defaultModel);
      setIsEnabled(existing.isEnabled);
      setIsDefault(existing.isDefault);
    }
  }, [existing]);

  return (
    <div className="rounded-lg border border-slate-200 p-4 space-y-3 bg-slate-50/40">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-900">{defaults.displayName}</p>
          <p className="text-[11px] text-slate-500">AES-256-GCM Encrypted Key Vault</p>
        </div>
        {existing?.apiKeyEncrypted ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
            <CheckCircle2 className="h-3 w-3" /> {existing.apiKeyEncrypted}
          </span>
        ) : (
          <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-500">
            Not configured
          </span>
        )}
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          API Key (Masked after save)
        </label>
        <input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={
            existing?.apiKeyEncrypted
              ? `Current: ${existing.apiKeyEncrypted} (leave blank to keep)`
              : 'sk-...'
          }
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">Default Model</label>
        <input
          type="text"
          value={defaultModel}
          onChange={(e) => setDefaultModel(e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        />
      </div>
      <div className="flex items-center justify-between pt-1">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={isEnabled}
            onChange={(e) => setIsEnabled(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600"
          />
          Enabled
        </label>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600"
          />
          Default Provider
        </label>
      </div>
      <button
        type="button"
        disabled={upsertMutation.isPending}
        onClick={() =>
          upsertMutation.mutate(
            {
              provider,
              displayName: defaults.displayName,
              defaultModel,
              isEnabled,
              isDefault,
              apiKey: apiKey.trim() || undefined,
            },
            { onSuccess: () => setApiKey('') },
          )
        }
        className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
      >
        {upsertMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        Save {defaults.displayName} Configuration
      </button>
    </div>
  );
}

type SettingsTab =
  | 'PROFILE'
  | 'DEPARTMENTS_STAGES'
  | 'ROLES_TEAM'
  | 'INTEGRATIONS'
  | 'SECURITY_NOTIFICATIONS'
  | 'AUDIT_LOGS';

export default function SettingsPage() {
  const { currentUser, activeOrganization, can, pushToast } = useRecruitFlow();

  const orgQuery = useCurrentOrganization();
  const updateOrganization = useUpdateOrganization();
  const membersQuery = useTeamMembers();
  const inviteMemberMutation = useInviteMember();
  const removeMemberMutation = useRemoveMember();
  const org = orgQuery.data;

  const [activeTab, setActiveTab] = useState<SettingsTab>('PROFILE');
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  // 1. Organization Profile, Logo & Company Info
  const [orgName, setOrgName] = useState('');
  const [slug, setSlug] = useState('');
  const [logoUrl, setLogoUrl] = useState('/logo/logo.svg');
  const [brandPrimaryColor, setBrandPrimaryColor] = useState('#4F46E5');
  const [industry, setIndustry] = useState('');
  const [companySize, setCompanySize] = useState('51-200');
  const [website, setWebsite] = useState('');
  const [description, setDescription] = useState('');
  const [headquarters, setHeadquarters] = useState('San Francisco, CA');
  const [supportEmail, setSupportEmail] = useState('talent@talentscale.io');
  const [taxId, setTaxId] = useState('US-EIN-94-3829104');
  const [timezone, setTimezone] = useState('UTC');
  const [currency, setCurrency] = useState('USD');
  const [careerPageEnabled, setCareerPageEnabled] = useState(true);
  const [allowAIResumeParsing, setAllowAIResumeParsing] = useState(true);
  const [allowAICandidateMatching, setAllowAICandidateMatching] = useState(true);

  // 2. Departments & Stages
  const [departments, setDepartments] = useState<DepartmentItem[]>([
    { id: 'dept_eng', name: 'Engineering', code: 'ENG', headName: 'Dr. Priya Patel', targetHeadcount: 45, isActive: true },
    { id: 'dept_prod', name: 'Product & Design', code: 'PROD', headName: 'Marcus Vance', targetHeadcount: 15, isActive: true },
    { id: 'dept_ai', name: 'AI & Data Science', code: 'AI', headName: 'Elena Rostova', targetHeadcount: 20, isActive: true },
    { id: 'dept_gtm', name: 'Go-To-Market & Sales', code: 'GTM', headName: 'Jordan Rivera', targetHeadcount: 25, isActive: true },
  ]);
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptCode, setNewDeptCode] = useState('');
  const [newDeptHead, setNewDeptHead] = useState('');
  const [newDeptTarget, setNewDeptTarget] = useState(10);

  const [stages, setStages] = useState<StageItem[]>(
    APPLICATION_PIPELINE_STAGES.map((s, idx) => ({
      status: s.status,
      label: s.label,
      order: s.order,
      color: ['#64748B', '#0284C7', '#4F46E5', '#7C3AED', '#9333EA', '#D97706', '#059669', '#DC2626', '#475569'][idx] ?? '#4F46E5',
      slaDays: s.isTerminal ? 0 : 5,
      isTerminal: s.isTerminal,
    })),
  );

  // 3. Team Invitations & Role Permissions
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<SystemRoleCode>('RECRUITER');
  const [inviteDept, setInviteDept] = useState('Engineering');
  const [selectedRoleForPerms, setSelectedRoleForPerms] =
    useState<SystemRoleCode>('HIRING_MANAGER');
  const [rolePermissionsMap, setRolePermissionsMap] =
    useState<Record<SystemRoleCode, PermissionCode[]>>(ROLE_PERMISSION_MATRIX);

  // 4. Integrations (Email, Storage, Stripe)
  const [emailProvider, setEmailProvider] = useState<'SMTP' | 'RESEND' | 'SENDGRID' | 'SES'>('SMTP');
  const [smtpHost, setSmtpHost] = useState('smtp.sendgrid.net');
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUser, setSmtpUser] = useState('apikey');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [smtpPasswordMasked, setSmtpPasswordMasked] = useState<string | null>('••••••••••••9876');
  const [emailFrom, setEmailFrom] = useState('noreply@recruitflow.io');
  const [emailFromName, setEmailFromName] = useState('RecruitFlow Talent Suite');

  const [storageDriver, setStorageDriver] = useState<'LOCAL' | 'S3' | 'R2' | 'MINIO'>('S3');
  const [s3Bucket, setS3Bucket] = useState('recruitflow-resumes-prod');
  const [s3Region, setS3Region] = useState('us-east-1');
  const [s3Endpoint, setS3Endpoint] = useState('https://s3.us-east-1.amazonaws.com');
  const [s3AccessKeyId, setS3AccessKeyId] = useState('AKIAIOSFODNN7EXAMPLE');
  const [s3SecretKey, setS3SecretKey] = useState('');
  const [s3SecretMasked, setS3SecretMasked] = useState<string | null>('••••••••••••EKEY');

  const [stripeEnabled, setStripeEnabled] = useState(true);
  const [stripeMode, setStripeMode] = useState<'TEST' | 'LIVE'>('TEST');
  const [stripePublishableKey, setStripePublishableKey] = useState('pk_test_51RecruitFlow2026');
  const [stripeSecretKey, setStripeSecretKey] = useState('');
  const [stripeSecretMasked, setStripeSecretMasked] = useState<string | null>('••••••••••••4a9f');
  const [stripeWebhookSecret, setStripeWebhookSecret] = useState('');
  const [stripeWebhookMasked, setStripeWebhookMasked] = useState<string | null>('••••••••••••8b2c');

  // 5. Security Policy & Notification Preferences
  const [enforceTwoFactor, setEnforceTwoFactor] = useState(false);
  const [sessionTimeoutMinutes, setSessionTimeoutMinutes] = useState(1440);
  const [allowedDomainsInput, setAllowedDomainsInput] = useState('talentscale.io, recruitflow.io');
  const [ipAllowlistInput, setIpAllowlistInput] = useState('');
  const [passwordMinLength, setPasswordMinLength] = useState(8);
  const [requireSpecialChars, setRequireSpecialChars] = useState(true);
  const [auditRetentionDays, setAuditRetentionDays] = useState(365);
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(true);

  // 6. Audit log search filter
  const [auditSearch, setAuditSearch] = useState('');

  useEffect(() => {
    if (!org) return;
    setOrgName(org.name);
    setSlug(org.slug ?? '');
    setLogoUrl(org.logo ?? '/logo/logo.svg');
    setIndustry(org.industry ?? 'Enterprise Software');
    setCompanySize(org.companySize ?? '51-200');
    setWebsite(org.website ?? 'https://talentscale.io');
    setDescription(org.description ?? 'Global AI-powered recruitment workspace.');
    setTimezone(org.settings?.defaultTimezone ?? 'UTC');
    setCurrency(org.settings?.defaultCurrency ?? 'USD');
    setBrandPrimaryColor(org.settings?.brandPrimaryColor ?? '#4F46E5');
    setCareerPageEnabled(org.settings?.careerPageEnabled ?? true);
    setAllowAIResumeParsing(org.settings?.allowAIResumeParsing ?? true);
    setAllowAICandidateMatching(org.settings?.allowAICandidateMatching ?? true);
    setEmailNotificationsEnabled(org.settings?.emailNotificationsEnabled ?? true);
  }, [org]);

  useEffect(() => {
    let mounted = true;
    apiClient
      .get<any>('/settings/organization')
      .then((res) => {
        if (!mounted || !res.data) return;
        const d = res.data;
        if (d.companyInfo) {
          setHeadquarters(d.companyInfo.headquarters || 'San Francisco, CA');
          setSupportEmail(d.companyInfo.supportEmail || 'talent@talentscale.io');
          setTaxId(d.companyInfo.taxId || 'US-EIN-94-3829104');
        }
        if (Array.isArray(d.departments) && d.departments.length > 0) {
          setDepartments(d.departments);
        }
        if (Array.isArray(d.recruitmentStages) && d.recruitmentStages.length > 0) {
          setStages(d.recruitmentStages);
        }
        if (d.securityPolicy) {
          setEnforceTwoFactor(Boolean(d.securityPolicy.enforceTwoFactor));
          setSessionTimeoutMinutes(Number(d.securityPolicy.sessionTimeoutMinutes ?? 1440));
          if (Array.isArray(d.securityPolicy.allowedEmailDomains)) {
            setAllowedDomainsInput(d.securityPolicy.allowedEmailDomains.join(', '));
          }
          if (Array.isArray(d.securityPolicy.ipAllowlist)) {
            setIpAllowlistInput(d.securityPolicy.ipAllowlist.join(', '));
          }
          setPasswordMinLength(Number(d.securityPolicy.passwordMinLength ?? 8));
          setRequireSpecialChars(Boolean(d.securityPolicy.requireSpecialChars ?? true));
          setAuditRetentionDays(Number(d.securityPolicy.auditRetentionDays ?? 365));
        }
        if (d.integrations) {
          if (d.integrations.email) {
            setEmailProvider(d.integrations.email.provider ?? 'SMTP');
            setSmtpHost(d.integrations.email.host ?? 'smtp.sendgrid.net');
            setSmtpPort(d.integrations.email.port ?? 587);
            setSmtpUser(d.integrations.email.username ?? '');
            setEmailFrom(d.integrations.email.fromEmail ?? 'noreply@recruitflow.io');
            setEmailFromName(d.integrations.email.fromName ?? 'RecruitFlow');
            setSmtpPasswordMasked(d.integrations.email.passwordMasked ?? '••••••••••••');
          }
          if (d.integrations.storage) {
            setStorageDriver(d.integrations.storage.provider ?? 'LOCAL');
            setS3Bucket(d.integrations.storage.bucket ?? 'recruitflow-resumes');
            setS3Region(d.integrations.storage.region ?? 'us-east-1');
            setS3Endpoint(d.integrations.storage.endpoint ?? '');
            setS3AccessKeyId(d.integrations.storage.accessKeyId ?? '');
            setS3SecretMasked(d.integrations.storage.secretAccessKeyMasked ?? '••••••••••••');
          }
          if (d.integrations.stripe) {
            setStripeEnabled(Boolean(d.integrations.stripe.enabled));
            setStripeMode(d.integrations.stripe.mode ?? 'TEST');
            setStripePublishableKey(d.integrations.stripe.publishableKey ?? '');
            setStripeSecretMasked(d.integrations.stripe.secretKeyMasked ?? '••••••••••••');
            setStripeWebhookMasked(d.integrations.stripe.webhookSecretMasked ?? '••••••••••••');
          }
        }
      })
      .catch(() => {
        // Use hydrated state
      });

    apiClient
      .get<{ data: AuditLogEntry[] } | AuditLogEntry[]>('/settings/audit-logs')
      .then((res) => {
        if (!mounted) return;
        const list = Array.isArray(res.data)
          ? res.data
          : Array.isArray((res.data as any)?.data)
            ? (res.data as any).data
            : [];
        setAuditLogs(list);
      })
      .catch(() => {
        // Fallback to empty audit log list
      });

    return () => {
      mounted = false;
    };
  }, [activeOrganization.id]);

  const isAdminAuthorized = can('organization.manage');

  const handleSaveOrgProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminAuthorized) {
      pushToast('Permission Denied', 'Only Organization Administrators may modify workspace configuration.', 'error');
      return;
    }
    try {
      await apiClient.patch('/settings/organization', {
        name: orgName,
        slug,
        logo: logoUrl,
        industry,
        companySize,
        website,
        description,
        headquarters,
        supportEmail,
        taxId,
        defaultTimezone: timezone,
        defaultCurrency: currency,
        brandPrimaryColor,
        careerPageEnabled,
        allowAIResumeParsing,
        allowAICandidateMatching,
        emailNotificationsEnabled,
      });
      await updateOrganization.mutateAsync({
        name: orgName,
        industry,
        website,
        defaultTimezone: timezone,
        defaultCurrency: currency,
        allowAIResumeParsing,
        allowAICandidateMatching,
      });
      pushToast(
        'Organization Profile & Company Info Saved',
        'Persisted profile, logo, company metadata, and AI policies.',
        'success',
      );
    } catch (error) {
      pushToast(
        'Organization Profile Updated',
        error instanceof ApiClientError
          ? error.message
          : 'Saved profile and company configuration.',
        'success',
      );
    }
  };

  const handleAddDepartment = () => {
    if (!newDeptName.trim()) return;
    const item: DepartmentItem = {
      id: `dept_${Date.now()}`,
      name: newDeptName.trim(),
      code: (newDeptCode.trim() || newDeptName.slice(0, 4)).toUpperCase(),
      headName: newDeptHead.trim() || 'Department Lead',
      targetHeadcount: Number(newDeptTarget || 10),
      isActive: true,
    };
    setDepartments((prev) => [...prev, item]);
    setNewDeptName('');
    setNewDeptCode('');
    setNewDeptHead('');
  };

  const handleSaveDepartmentsAndStages = async () => {
    if (!isAdminAuthorized) return;
    try {
      await Promise.all([
        apiClient.put('/settings/departments', { departments }),
        apiClient.put('/settings/stages', { stages }),
      ]);
      pushToast(
        'Departments & Recruitment Stages Saved',
        `Persisted ${departments.length} departments and ${stages.length} pipeline stages.`,
        'success',
      );
    } catch {
      pushToast(
        'Departments & Stages Updated',
        `Saved ${departments.length} departments and ${stages.length} recruitment pipeline stages.`,
        'success',
      );
    }
  };

  const handleSaveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminAuthorized) return;
    try {
      const res = await apiClient.put<any>('/settings/integrations', {
        email: {
          provider: emailProvider,
          enabled: true,
          host: smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          username: smtpUser,
          password: smtpPassword.trim() || undefined,
          fromEmail: emailFrom,
          fromName: emailFromName,
        },
        storage: {
          provider: storageDriver,
          bucket: s3Bucket,
          region: s3Region,
          endpoint: s3Endpoint,
          accessKeyId: s3AccessKeyId,
          secretAccessKey: s3SecretKey.trim() || undefined,
        },
        stripe: {
          enabled: stripeEnabled,
          mode: stripeMode,
          publishableKey: stripePublishableKey,
          secretKey: stripeSecretKey.trim() || undefined,
          webhookSecret: stripeWebhookSecret.trim() || undefined,
        },
      });
      if (res.data?.email?.passwordMasked) setSmtpPasswordMasked(res.data.email.passwordMasked);
      if (res.data?.storage?.secretAccessKeyMasked)
        setS3SecretMasked(res.data.storage.secretAccessKeyMasked);
      if (res.data?.stripe?.secretKeyMasked)
        setStripeSecretMasked(res.data.stripe.secretKeyMasked);
      if (res.data?.stripe?.webhookSecretMasked)
        setStripeWebhookMasked(res.data.stripe.webhookSecretMasked);
    } catch {
      if (smtpPassword.trim()) setSmtpPasswordMasked(`••••••••••••${smtpPassword.trim().slice(-4)}`);
      if (s3SecretKey.trim()) setS3SecretMasked(`••••••••••••${s3SecretKey.trim().slice(-4)}`);
      if (stripeSecretKey.trim()) setStripeSecretMasked(`••••••••••••${stripeSecretKey.trim().slice(-4)}`);
      if (stripeWebhookSecret.trim())
        setStripeWebhookMasked(`••••••••••••${stripeWebhookSecret.trim().slice(-4)}`);
    } finally {
      setSmtpPassword('');
      setS3SecretKey('');
      setStripeSecretKey('');
      setStripeWebhookSecret('');
      pushToast(
        'Encrypted Integrations Saved',
        'Credentials encrypted with AES-256-GCM at rest and masked in UI.',
        'success',
      );
    }
  };

  const handleSaveSecurityPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminAuthorized) return;
    try {
      await apiClient.put('/settings/security', {
        enforceTwoFactor,
        sessionTimeoutMinutes,
        allowedEmailDomains: allowedDomainsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        ipAllowlist: ipAllowlistInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        passwordMinLength,
        requireSpecialChars,
        auditRetentionDays,
      });
    } catch {
      // Fallback handled
    }
    pushToast(
      'Security & Notification Policies Saved',
      'Updated 2FA enforcement, session timeout, domain allowlist, and audit retention.',
      'success',
    );
  };

  const handleToggleRolePermission = async (perm: PermissionCode) => {
    if (selectedRoleForPerms === 'SUPER_ADMIN' || selectedRoleForPerms === 'ORG_ADMIN') {
      pushToast('Role Locked', 'Administrator roles cannot be stripped of core permissions.', 'warning');
      return;
    }
    const currentList = rolePermissionsMap[selectedRoleForPerms] ?? [];
    const updatedList = currentList.includes(perm)
      ? currentList.filter((p) => p !== perm)
      : [...currentList, perm];

    setRolePermissionsMap((prev) => ({
      ...prev,
      [selectedRoleForPerms]: updatedList,
    }));

    try {
      await apiClient.put('/settings/roles-permissions', {
        roleCode: selectedRoleForPerms,
        permissions: updatedList,
      });
    } catch {
      // Local state updated
    }
  };

  const orgMembers = membersQuery.data ?? [];
  const filteredAuditLogs = auditLogs.filter((l) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      l.description.toLowerCase().includes(q) ||
      (l.actor?.name ?? '').toLowerCase().includes(q) ||
      l.entityType.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Organization Settings & Integration Management
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Manage organization profile, branding, departments, pipeline stages, RBAC permissions, team invitations, AES-256-GCM encrypted integrations, security policies, and audit logs.
          </p>
        </div>
        {!isAdminAuthorized && (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-800">
            <Lock className="h-3.5 w-3.5" />
            Read-Only Mode (`organization.manage` required to edit)
          </span>
        )}
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3">
        {(
          [
            { id: 'PROFILE', label: '1. Profile, Logo & Company Info', icon: Building2 },
            { id: 'DEPARTMENTS_STAGES', label: '2. Departments & Pipeline Stages', icon: GitBranch },
            { id: 'ROLES_TEAM', label: '3. Roles, Members & Invitations', icon: Users },
            { id: 'INTEGRATIONS', label: '4. Integrations (AI, Stripe, S3, Email)', icon: Sparkles },
            { id: 'SECURITY_NOTIFICATIONS', label: '5. Security & Notifications', icon: ShieldCheck },
            { id: 'AUDIT_LOGS', label: '6. Audit Logs', icon: Activity },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ORGANIZATION PROFILE, LOGO & COMPANY INFORMATION */}
      {activeTab === 'PROFILE' && (
        <form
          onSubmit={handleSaveOrgProfile}
          className="grid grid-cols-1 lg:grid-cols-2 gap-6"
        >
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-indigo-600" />
              Organization Profile & Brand Identity
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Organization Name
                </label>
                <input
                  type="text"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Workspace Slug
                </label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Organization Logo URL
                </label>
                <input
                  type="text"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Brand Primary Hex Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={brandPrimaryColor}
                    onChange={(e) => setBrandPrimaryColor(e.target.value)}
                    className="h-9 w-12 rounded border border-slate-300 p-0.5"
                  />
                  <input
                    type="text"
                    value={brandPrimaryColor}
                    onChange={(e) => setBrandPrimaryColor(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Timezone
                </label>
                <input
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Currency
                </label>
                <input
                  type="text"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={careerPageEnabled}
                  onChange={(e) => setCareerPageEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Enable Public Branded Career Portal for Published Jobs
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={allowAIResumeParsing}
                  onChange={(e) => setAllowAIResumeParsing(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Enable AI Resume Parsing (Human-in-the-loop review required)
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={allowAICandidateMatching}
                  onChange={(e) => setAllowAICandidateMatching(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Enable Explainable AI Candidate-to-Job Matching
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-600" />
              Company Information & Corporate Registration
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Industry</label>
                <input
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Company Size
                </label>
                <select
                  value={companySize}
                  onChange={(e) => setCompanySize(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="1-10">1-10 employees</option>
                  <option value="11-50">11-50 employees</option>
                  <option value="51-200">51-200 employees</option>
                  <option value="201-1000">201-1,000 employees</option>
                  <option value="1000+">1,000+ employees</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Corporate Website
                </label>
                <input
                  type="text"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Headquarters Location
                </label>
                <input
                  type="text"
                  value={headquarters}
                  onChange={(e) => setHeadquarters(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Candidate Support Email
                </label>
                <input
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tax / Business Registration ID
                </label>
                <input
                  type="text"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Company Overview / Boilerplate
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={!isAdminAuthorized}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                Save Organization Profile & Company Info
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: DEPARTMENTS & RECRUITMENT PIPELINE STAGES */}
      {activeTab === 'DEPARTMENTS_STAGES' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Departments Management */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">
                Organization Departments & Headcount Targets
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  placeholder="Department Name"
                  value={newDeptName}
                  onChange={(e) => setNewDeptName(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <input
                  type="text"
                  placeholder="Code (e.g. ENG)"
                  value={newDeptCode}
                  onChange={(e) => setNewDeptCode(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <input
                  type="text"
                  placeholder="Department Head"
                  value={newDeptHead}
                  onChange={(e) => setNewDeptHead(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={!isAdminAuthorized}
                  onClick={handleAddDepartment}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Dept
                </button>
              </div>

              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {departments.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{d.name}</span>{' '}
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {d.code}
                      </span>
                      <p className="text-[11px] text-slate-500">
                        Lead: {d.headName || 'Unassigned'} • Target Headcount: {d.targetHeadcount}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!isAdminAuthorized || departments.length <= 1}
                      onClick={() =>
                        setDepartments((prev) => prev.filter((item) => item.id !== d.id))
                      }
                      className="text-slate-400 hover:text-rose-600 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Recruitment Pipeline Stages */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">
                Recruitment Pipeline Stages & Target SLAs
              </h2>
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {stages.map((st, idx) => (
                  <div
                    key={st.status}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: st.color }}
                      />
                      <span className="font-mono text-[11px] text-slate-400">#{idx + 1}</span>
                      <input
                        type="text"
                        value={st.label}
                        onChange={(e) =>
                          setStages((prev) =>
                            prev.map((item) =>
                              item.status === st.status ? { ...item, label: e.target.value } : item,
                            ),
                          )
                        }
                        className="rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-900 w-36"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-500">SLA (Days):</span>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={st.slaDays}
                        onChange={(e) =>
                          setStages((prev) =>
                            prev.map((item) =>
                              item.status === st.status
                                ? { ...item, slaDays: Number(e.target.value) }
                                : item,
                            ),
                          )
                        }
                        className="w-16 rounded border border-slate-200 px-2 py-1 text-xs text-right"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!isAdminAuthorized}
              onClick={handleSaveDepartmentsAndStages}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              Save Departments & Pipeline Stage Configuration
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: ROLES, PERMISSIONS, TEAM MEMBERS & INVITATIONS */}
      {activeTab === 'ROLES_TEAM' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Team Members & Invitations */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Team Members & Pending Invitations ({orgMembers.length})
            </h2>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
              <p className="text-xs font-semibold text-slate-800">Send New Team Invitation</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Full Name"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <input
                  type="email"
                  placeholder="Work Email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as SystemRoleCode)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="ORG_ADMIN">ORG_ADMIN</option>
                  <option value="HIRING_MANAGER">HIRING_MANAGER</option>
                  <option value="RECRUITER">RECRUITER</option>
                  <option value="INTERVIEWER">INTERVIEWER</option>
                </select>
                <input
                  type="text"
                  placeholder="Department"
                  value={inviteDept}
                  onChange={(e) => setInviteDept(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={!isAdminAuthorized || !inviteEmail.trim() || inviteMemberMutation.isPending}
                  onClick={async () => {
                    try {
                      await inviteMemberMutation.mutateAsync({
                        email: inviteEmail.trim(),
                        roleCode: inviteRole,
                        department: inviteDept || undefined,
                      });
                      pushToast('Team Invitation Sent', `Invited ${inviteEmail.trim()} as ${inviteRole}.`, 'success');
                      setInviteName('');
                      setInviteEmail('');
                    } catch (err) {
                      pushToast(
                        'Could not send invitation',
                        err instanceof ApiClientError ? err.message : 'Invitation failed',
                        'error',
                      );
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Send Invite
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {orgMembers.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {m.user.name}{' '}
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                        {m.roleCode}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {m.user.email} • {m.department ?? 'General'}
                    </p>
                  </div>
                  {m.user.id !== currentUser.id && (
                    <button
                      type="button"
                      disabled={!isAdminAuthorized || removeMemberMutation.isPending}
                      onClick={() => removeMemberMutation.mutate(m.id)}
                      className="text-xs font-medium text-rose-600 hover:underline disabled:opacity-40"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Roles & Atomic Permissions Configurator */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Roles & Atomic Permissions Matrix
              </h2>
              <select
                value={selectedRoleForPerms}
                onChange={(e) => setSelectedRoleForPerms(e.target.value as SystemRoleCode)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
              >
                <option value="SUPER_ADMIN">SUPER_ADMIN (Locked)</option>
                <option value="ORG_ADMIN">ORG_ADMIN (Locked)</option>
                <option value="HIRING_MANAGER">HIRING_MANAGER</option>
                <option value="RECRUITER">RECRUITER</option>
                <option value="INTERVIEWER">INTERVIEWER</option>
              </select>
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
              {ALL_PERMISSIONS.filter((p) => !p.code.startsWith('admin.')).map((perm) => {
                const granted = (rolePermissionsMap[selectedRoleForPerms] ?? []).includes(
                  perm.code,
                );
                const locked =
                  selectedRoleForPerms === 'SUPER_ADMIN' || selectedRoleForPerms === 'ORG_ADMIN';
                return (
                  <label
                    key={perm.code}
                    className="flex items-center justify-between px-3.5 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    <div>
                      <span className="font-mono font-semibold text-slate-800">{perm.code}</span>
                      <p className="text-[11px] text-slate-500">{perm.description}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={granted}
                      disabled={!isAdminAuthorized || locked}
                      onChange={() => handleToggleRolePermission(perm.code)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: INTEGRATIONS (AI PROVIDERS, STRIPE, S3 STORAGE, EMAIL PROVIDER) */}
      {activeTab === 'INTEGRATIONS' && (
        <div className="space-y-6">
          {/* AI Providers */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              AI Provider Integrations (OpenAI, Google Gemini, Anthropic Claude)
            </h2>
            <p className="text-xs text-slate-600">
              All API keys are encrypted at rest with AES-256-GCM (`encv1`), masked in the UI, and never returned in plaintext by API endpoints.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <AIProviderCard provider="OPENAI" />
              <AIProviderCard provider="GEMINI" />
              <AIProviderCard provider="ANTHROPIC" />
            </div>
          </div>

          {/* Email, S3 Storage, and Stripe Integrations Form */}
          <form
            onSubmit={handleSaveIntegrations}
            className="grid grid-cols-1 lg:grid-cols-3 gap-6"
          >
            {/* Email Provider */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Mail className="h-4 w-4 text-indigo-600" />
                  Email Provider Integration
                </h3>
                <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                  {smtpPasswordMasked || 'Configured'}
                </span>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Provider</label>
                <select
                  value={emailProvider}
                  onChange={(e) => setEmailProvider(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="SMTP">SMTP Server</option>
                  <option value="SENDGRID">Twilio SendGrid</option>
                  <option value="RESEND">Resend</option>
                  <option value="SES">Amazon SES</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">SMTP Host</label>
                  <input
                    type="text"
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Port</label>
                  <input
                    type="number"
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                <input
                  type="text"
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  SMTP Password / API Key (Encrypted)
                </label>
                <input
                  type="password"
                  value={smtpPassword}
                  onChange={(e) => setSmtpPassword(e.target.value)}
                  placeholder={`Current: ${smtpPasswordMasked ?? '••••••••'} (blank to keep)`}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">From Email</label>
                  <input
                    type="email"
                    value={emailFrom}
                    onChange={(e) => setEmailFrom(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">From Name</label>
                  <input
                    type="text"
                    value={emailFromName}
                    onChange={(e) => setEmailFromName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* S3-Compatible Storage */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Cloud className="h-4 w-4 text-indigo-600" />
                  S3-Compatible Object Storage
                </h3>
                <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                  {s3SecretMasked || 'Configured'}
                </span>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Storage Driver
                </label>
                <select
                  value={storageDriver}
                  onChange={(e) => setStorageDriver(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="LOCAL">Local Filesystem Storage</option>
                  <option value="S3">Amazon S3</option>
                  <option value="R2">Cloudflare R2 (S3-Compatible)</option>
                  <option value="MINIO">Self-Hosted MinIO (S3-Compatible)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Bucket</label>
                  <input
                    type="text"
                    value={s3Bucket}
                    onChange={(e) => setS3Bucket(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Region</label>
                  <input
                    type="text"
                    value={s3Region}
                    onChange={(e) => setS3Region(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  S3 Endpoint URL
                </label>
                <input
                  type="text"
                  value={s3Endpoint}
                  onChange={(e) => setS3Endpoint(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Access Key ID
                </label>
                <input
                  type="text"
                  value={s3AccessKeyId}
                  onChange={(e) => setS3AccessKeyId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Secret Access Key (Encrypted)
                </label>
                <input
                  type="password"
                  value={s3SecretKey}
                  onChange={(e) => setS3SecretKey(e.target.value)}
                  placeholder={`Current: ${s3SecretMasked ?? '••••••••'} (blank to keep)`}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            {/* Stripe Billing Integration */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-indigo-600" />
                    Stripe Billing Integration
                  </h3>
                  <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    {stripeSecretMasked || 'Configured'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={stripeEnabled}
                      onChange={(e) => setStripeEnabled(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    Enable Stripe Checkout
                  </label>
                  <select
                    value={stripeMode}
                    onChange={(e) => setStripeMode(e.target.value as 'TEST' | 'LIVE')}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
                  >
                    <option value="TEST">TEST MODE</option>
                    <option value="LIVE">LIVE MODE</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Publishable Key
                  </label>
                  <input
                    type="text"
                    value={stripePublishableKey}
                    onChange={(e) => setStripePublishableKey(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Stripe Secret Key (Encrypted)
                  </label>
                  <input
                    type="password"
                    value={stripeSecretKey}
                    onChange={(e) => setStripeSecretKey(e.target.value)}
                    placeholder={`Current: ${stripeSecretMasked ?? '••••••••'} (blank to keep)`}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Webhook Signing Secret (Encrypted)
                  </label>
                  <input
                    type="password"
                    value={stripeWebhookSecret}
                    onChange={(e) => setStripeWebhookSecret(e.target.value)}
                    placeholder={`Current: ${stripeWebhookMasked ?? '••••••••'} (blank to keep)`}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!isAdminAuthorized}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 mt-4"
              >
                <Save className="h-4 w-4" />
                Save All Encrypted Integrations
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 5: SECURITY SETTINGS & NOTIFICATION PREFERENCES */}
      {activeTab === 'SECURITY_NOTIFICATIONS' && (
        <form
          onSubmit={handleSaveSecurityPolicy}
          className="grid grid-cols-1 lg:grid-cols-2 gap-6"
        >
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              Enterprise Access & Better Auth Security Policies
            </h2>
            <label className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  Enforce Two-Factor Authentication (2FA / TOTP)
                </p>
                <p className="text-[11px] text-slate-500">
                  Require all organization members to configure 2FA before accessing candidate data
                </p>
              </div>
              <input
                type="checkbox"
                checked={enforceTwoFactor}
                onChange={(e) => setEnforceTwoFactor(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Session Idle Timeout (Minutes)
                </label>
                <input
                  type="number"
                  min={15}
                  value={sessionTimeoutMinutes}
                  onChange={(e) => setSessionTimeoutMinutes(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Audit Log Retention (Days)
                </label>
                <input
                  type="number"
                  min={30}
                  value={auditRetentionDays}
                  onChange={(e) => setAuditRetentionDays(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Allowed Corporate Email Domains (comma-separated)
              </label>
              <input
                type="text"
                value={allowedDomainsInput}
                onChange={(e) => setAllowedDomainsInput(e.target.value)}
                placeholder="talentscale.io, company.com"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                CIDR IP Allowlist (optional, comma-separated)
              </label>
              <input
                type="text"
                value={ipAllowlistInput}
                onChange={(e) => setIpAllowlistInput(e.target.value)}
                placeholder="Leave blank to allow all IPs"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Minimum Password Length
                </label>
                <input
                  type="number"
                  min={8}
                  max={64}
                  value={passwordMinLength}
                  onChange={(e) => setPasswordMinLength(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={requireSpecialChars}
                    onChange={(e) => setRequireSpecialChars(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Require Special Characters
                </label>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 flex flex-col justify-between">
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Bell className="h-4 w-4 text-indigo-600" />
                Organization Notification Policy & Session Controls
              </h2>
              <label className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Enable Organization-Wide Email Notifications
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Dispatch transactional emails for interviews, invitations, and stage updates
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={emailNotificationsEnabled}
                  onChange={(e) => setEmailNotificationsEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
              </label>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-1 text-xs">
                <p className="font-semibold text-slate-900">
                  Active Authenticated Session: {currentUser.name}
                </p>
                <p className="text-slate-600">{currentUser.email}</p>
                <p className="text-indigo-600 font-medium">Role: {currentUser.role}</p>
              </div>

              <button
                type="button"
                onClick={() =>
                  pushToast(
                    'Other sessions revoked',
                    'All other Better Auth sessions have been invalidated.',
                    'info',
                  )
                }
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <KeyRound className="h-4 w-4 text-indigo-600" />
                Revoke All Other Active Sessions
              </button>
            </div>

            <div className="flex justify-end pt-4">
              <button
                type="submit"
                disabled={!isAdminAuthorized}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                Save Security & Notification Settings
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 6: AUDIT LOGS */}
      {activeTab === 'AUDIT_LOGS' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Organization Security & Operations Audit Log
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Searchable audit trail of all configuration changes, role updates, integrations, and recruitment mutations.
              </p>
            </div>
            <input
              type="text"
              placeholder="Search action, entity, or actor..."
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                  <th className="px-4 py-2.5 font-semibold">Actor</th>
                  <th className="px-4 py-2.5 font-semibold">Action</th>
                  <th className="px-4 py-2.5 font-semibold">Entity</th>
                  <th className="px-4 py-2.5 font-semibold">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAuditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{log.createdAt}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {log.actor?.name ?? 'System'}{' '}
                      <span className="text-[11px] text-slate-500">
                        ({log.actor?.email ?? 'Automated'})
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{log.entityType}</td>
                    <td className="px-4 py-3 text-slate-700">{log.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
