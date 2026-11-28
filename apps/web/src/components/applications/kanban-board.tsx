'use client';

import * as React from 'react';
import {
  DndContext,
  DragOverlay,
  getFirstCollision,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DraggableAttributes,
  type DraggableSyntheticListeners,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
  type DropAnimation,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { ChevronRight, GripVertical } from 'lucide-react';
import type { ApplicationStatus } from '@recruitflow/types';
import { APPLICATION_PIPELINE_STAGES } from '@recruitflow/shared';
import type { KanbanApplication } from '@/features/applications/use-applications';
import { AIMatchBadge } from '@/components/shared/ai-match-badge';
import { formatDate, getApplicationStageStyle, getInitials } from '@/lib/utils';

export interface CandidateLite {
  id: string;
  fullName: string;
  currentTitle?: string | null;
}

export interface JobLite {
  id: string;
  title: string;
}

type ReorderUpdate = { applicationId: string; status: ApplicationStatus; stageOrder: number };

/** Where the dragged card would land: a column, and an index among that column's other cards. */
type DropTarget = { status: ApplicationStatus; index: number };

interface ActiveDrag {
  id: string;
  sourceStatus: ApplicationStatus;
  originIndex: number;
  height: number;
}

interface KanbanBoardProps {
  applications: KanbanApplication[];
  candidates: CandidateLite[];
  jobs: JobLite[];
  canEdit: boolean;
  onInspectMatch: (app: KanbanApplication) => void;
  onReorder: (updates: ReorderUpdate[]) => Promise<void>;
  onMoveStage: (applicationId: string, nextStatus: ApplicationStatus) => Promise<void>;
}

const MOTION_MS = 200;
const MOTION_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const CARD_GAP_PX = 10;

function sortByStage(apps: KanbanApplication[], status: ApplicationStatus) {
  return apps
    .filter((a) => a.status === status)
    .slice()
    .sort((a, b) => (a.stageOrder ?? 0) - (b.stageOrder ?? 0));
}

const FORWARD_STAGE_ORDER: ApplicationStatus[] = [
  'NEW',
  'SCREENING',
  'SHORTLISTED',
  'INTERVIEW',
  'ASSESSMENT',
  'OFFER',
  'HIRED',
];

function getNextStage(current: ApplicationStatus): ApplicationStatus | null {
  const idx = FORWARD_STAGE_ORDER.indexOf(current);
  if (idx === -1 || idx >= FORWARD_STAGE_ORDER.length - 1) return null;
  return FORWARD_STAGE_ORDER[idx + 1] ?? null;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * FLIP animation for a list: after every render, any child marked with
 * `data-flip-id` whose layout position changed slides from its old position
 * to the new one, so cards glide out of the way instead of jumping.
 * Positions use offsetTop, which ignores transforms and scroll.
 */
function useFlipList(listRef: React.RefObject<HTMLDivElement | null>) {
  const previousTops = React.useRef(new Map<string, number>());

  React.useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const reduceMotion = prefersReducedMotion();
    const nextTops = new Map<string, number>();

    list.querySelectorAll<HTMLElement>('[data-flip-id]').forEach((el) => {
      const id = el.dataset.flipId!;
      const top = el.offsetTop;
      nextTops.set(id, top);
      const before = previousTops.current.get(id);
      if (!reduceMotion && before !== undefined && before !== top) {
        el.animate(
          [{ transform: `translateY(${before - top}px)` }, { transform: 'translateY(0)' }],
          { duration: MOTION_MS, easing: MOTION_EASING },
        );
      }
    });

    previousTops.current = nextTops;
  });
}

function KanbanCard({
  app,
  candidateName,
  candidateTitle,
  jobTitle,
  onInspectMatch,
  onChangeStatus,
  onAdvance,
  rootRef,
  dragAttributes,
  dragListeners,
  interactive,
  landed,
}: {
  app: KanbanApplication;
  candidateName: string;
  candidateTitle?: string;
  jobTitle?: string;
  onInspectMatch: () => void;
  onChangeStatus?: (status: ApplicationStatus) => void;
  onAdvance?: () => void;
  rootRef?: (node: HTMLElement | null) => void;
  dragAttributes?: DraggableAttributes;
  dragListeners?: DraggableSyntheticListeners;
  /** Hover lift is disabled while any card is being dragged, so cards don't jitter under the pointer. */
  interactive?: boolean;
  landed?: boolean;
}) {
  const nextStage = getNextStage(app.status);
  const isDraggable = Boolean(dragListeners);

  return (
    <div
      ref={rootRef}
      aria-label={isDraggable ? `${candidateName}'s application, currently in ${app.status} stage` : undefined}
      {...dragAttributes}
      {...dragListeners}
      className={`rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm transition-[box-shadow,border-color,transform] duration-150 ${
        isDraggable ? 'cursor-grab touch-none select-none active:cursor-grabbing' : ''
      } ${
        isDraggable && interactive ? 'hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md' : ''
      } ${landed ? 'kanban-card-landed' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {isDraggable ? <GripVertical className="h-4 w-4 shrink-0 text-slate-300" /> : null}
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EEF2FF] text-xs font-semibold text-[#4F46E5]">
            {getInitials(candidateName)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold leading-tight text-slate-900">
              {candidateName}
            </p>
            <p className="truncate text-[11px] text-slate-500">{candidateTitle}</p>
          </div>
        </div>

        <div className="shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          <AIMatchBadge score={app.aiMatch?.overallScore ?? null} onClick={onInspectMatch} />
        </div>
      </div>

      <div className="mt-2.5 rounded-md bg-[#F8FAFC] px-2.5 py-1.5">
        <p className="text-[11px] font-medium text-slate-800 line-clamp-1">
          {jobTitle ?? 'Job Requisition'}
        </p>
        <p className="text-[10px] text-slate-400 font-mono">
          App ID: {app.id} · {formatDate(app.appliedAt)}
        </p>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1">
        {(app.aiMatch?.matchingSkills ?? []).slice(0, 3).map((sk) => (
          <span
            key={sk}
            className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
          >
            {sk}
          </span>
        ))}
      </div>

      {onChangeStatus ? (
        <div
          className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <select
            aria-label={`Change stage for application ${app.id}`}
            value={app.status}
            onChange={(e) => onChangeStatus(e.target.value as ApplicationStatus)}
            className="h-8 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 text-[11px] font-medium text-slate-700 focus:border-[#4F46E5] focus:outline-none"
          >
            {APPLICATION_PIPELINE_STAGES.map((s) => (
              <option key={s.status} value={s.status}>
                {s.label}
              </option>
            ))}
          </select>

          {nextStage && onAdvance && (
            <button
              type="button"
              onClick={onAdvance}
              className="inline-flex h-8 items-center gap-0.5 rounded-md bg-[#EEF2FF] px-2.5 text-[11px] font-semibold text-[#4F46E5] transition-colors hover:bg-indigo-100"
            >
              <span>Advance</span>
              <ChevronRight className="h-3 w-3" />
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

function DraggableKanbanCard(
  props: React.ComponentProps<typeof KanbanCard> & { collapsed: boolean },
) {
  const { collapsed, ...cardProps } = props;
  const { attributes, listeners, setNodeRef } = useDraggable({ id: props.app.id });

  // While this card is being dragged it stays mounted (dnd-kit's sensors
  // listen on it for the rest of the gesture) but collapses to zero height:
  // the drop placeholder shows where it will land instead.
  return (
    <div
      data-card-id={props.app.id}
      data-flip-id={collapsed ? undefined : props.app.id}
      style={
        collapsed
          ? { height: 0, marginBottom: 0, overflow: 'hidden', opacity: 0, pointerEvents: 'none' }
          : { marginBottom: CARD_GAP_PX }
      }
    >
      <KanbanCard
        {...cardProps}
        rootRef={setNodeRef}
        dragAttributes={attributes}
        dragListeners={listeners}
      />
    </div>
  );
}

function DropPlaceholder({
  height,
  placeholderRef,
}: {
  height: number;
  placeholderRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      ref={placeholderRef}
      data-flip-id="__drop-placeholder__"
      aria-hidden
      className="kanban-drop-placeholder rounded-xl border-2 border-dashed border-[#A5B4FC] bg-[#EEF2FF]/70"
      style={{ height, marginBottom: CARD_GAP_PX }}
    />
  );
}

function KanbanColumn({
  status,
  label,
  apps,
  candidates,
  jobs,
  canEdit,
  activeDrag,
  dropTarget,
  landedId,
  registerList,
  placeholderRef,
  onInspectMatch,
  onMoveStage,
}: {
  status: ApplicationStatus;
  label: string;
  apps: KanbanApplication[];
  candidates: CandidateLite[];
  jobs: JobLite[];
  canEdit: boolean;
  activeDrag: ActiveDrag | null;
  dropTarget: DropTarget | null;
  landedId: string | null;
  registerList: (status: ApplicationStatus, node: HTMLDivElement | null) => void;
  placeholderRef: React.RefObject<HTMLDivElement | null>;
  onInspectMatch: (app: KanbanApplication) => void;
  onMoveStage: (applicationId: string, nextStatus: ApplicationStatus) => Promise<void>;
}) {
  const { setNodeRef } = useDroppable({ id: status });
  const stageStyle = getApplicationStageStyle(status);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  useFlipList(listRef);

  const isTarget = Boolean(activeDrag && dropTarget?.status === status);
  const placeholderIndex = isTarget ? dropTarget!.index : -1;

  // Build the rendered sequence: every card (the dragged one collapsed in
  // place), plus the placeholder inserted at the target index counted among
  // the *other* cards.
  const items: React.ReactNode[] = [];
  let visibleIndex = 0;
  for (const app of apps) {
    const isActive = activeDrag?.id === app.id;
    if (!isActive && visibleIndex === placeholderIndex) {
      items.push(
        <DropPlaceholder
          key="__drop-placeholder__"
          height={activeDrag!.height}
          placeholderRef={placeholderRef}
        />,
      );
    }
    const candidate = candidates.find((c) => c.id === app.candidateId);
    const job = jobs.find((j) => j.id === app.jobId);
    const nextStage = getNextStage(app.status);
    items.push(
      <DraggableKanbanCard
        key={app.id}
        app={app}
        collapsed={isActive}
        interactive={!activeDrag}
        landed={landedId === app.id}
        candidateName={candidate?.fullName ?? 'Candidate'}
        candidateTitle={candidate?.currentTitle ?? undefined}
        jobTitle={job?.title}
        onInspectMatch={() => onInspectMatch(app)}
        onChangeStatus={
          canEdit
            ? (nextStatus) => {
                void onMoveStage(app.id, nextStatus);
              }
            : undefined
        }
        onAdvance={
          canEdit
            ? () => {
                if (nextStage) void onMoveStage(app.id, nextStage);
              }
            : undefined
        }
      />,
    );
    if (!isActive) visibleIndex += 1;
  }
  if (placeholderIndex !== -1 && placeholderIndex >= visibleIndex) {
    items.push(
      <DropPlaceholder
        key="__drop-placeholder__"
        height={activeDrag!.height}
        placeholderRef={placeholderRef}
      />,
    );
  }

  const visibleCount = apps.filter((a) => a.id !== activeDrag?.id).length;

  return (
    <div
      ref={setNodeRef}
      className={`flex h-full w-[86vw] max-w-[320px] min-h-0 shrink-0 snap-center flex-col rounded-xl border p-3 transition-colors duration-200 sm:w-[295px] ${
        isTarget ? 'border-[#C7D2FE] bg-[#EEF2FF]/60' : 'border-[#E2E8F0] bg-[#F1F5F9]/75'
      }`}
    >
      <div className="mb-3 flex shrink-0 items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${stageStyle.dot}`} />
          <span className="text-xs font-semibold text-slate-900">{label}</span>
        </div>
        <span className="rounded-full border border-[#E2E8F0] bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
          {isTarget && activeDrag?.sourceStatus !== status ? visibleCount + 1 : visibleCount}
        </span>
      </div>

      <div
        ref={(node) => {
          listRef.current = node;
          registerList(status, node);
        }}
        className="relative flex min-h-0 flex-1 flex-col overflow-y-auto pr-1"
      >
        {items}
      </div>
    </div>
  );
}

export function KanbanBoard({
  applications,
  candidates,
  jobs,
  canEdit,
  onInspectMatch,
  onReorder,
  onMoveStage,
}: KanbanBoardProps) {
  const [activeDrag, setActiveDrag] = React.useState<ActiveDrag | null>(null);
  const [dropTarget, setDropTarget] = React.useState<DropTarget | null>(null);
  const dropTargetRef = React.useRef<DropTarget | null>(null);
  const [landedId, setLandedId] = React.useState<string | null>(null);

  // Moves applied locally the instant a card is dropped, layered over the
  // server data until the reorder request settles. This guarantees the card
  // never flashes back to its old column while the request (and the query
  // cache's own optimistic update) catches up. On failure the layer is
  // dropped and the cache rollback shows the original position again.
  const [optimistic, setOptimistic] = React.useState<Record<string, ReorderUpdate>>({});

  const listNodes = React.useRef(new Map<ApplicationStatus, HTMLDivElement>());
  const placeholderRef = React.useRef<HTMLDivElement | null>(null);
  const pendingCommit = React.useRef<(() => void) | null>(null);
  const commitFallbackTimer = React.useRef<number | null>(null);

  const sensors = useSensors(
    // Mouse/trackpad: a small drag threshold so plain clicks (badges, selects,
    // the Advance button) never get mistaken for the start of a drag.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Touch: a brief press-and-hold before a drag starts, so a normal swipe
    // still scrolls the column instead of lifting the card.
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  // Read-only viewers (no applications.update permission) get an empty
  // sensor set so dnd-kit never initiates a drag.
  const emptySensors = useSensors();

  const effectiveApps = React.useMemo(
    () =>
      applications.map((app) => {
        const override = optimistic[app.id];
        return override ? { ...app, status: override.status, stageOrder: override.stageOrder } : app;
      }),
    [applications, optimistic],
  );

  const columns = React.useMemo(
    () =>
      APPLICATION_PIPELINE_STAGES.map((stage) => ({
        status: stage.status,
        label: stage.label,
        apps: sortByStage(effectiveApps, stage.status),
      })),
    [effectiveApps],
  );

  const stageStatuses = React.useMemo(
    () => new Set<string>(APPLICATION_PIPELINE_STAGES.map((s) => s.status)),
    [],
  );

  const activeApp = activeDrag ? effectiveApps.find((a) => a.id === activeDrag.id) ?? null : null;

  const registerList = React.useCallback((status: ApplicationStatus, node: HTMLDivElement | null) => {
    if (node) listNodes.current.set(status, node);
    else listNodes.current.delete(status);
  }, []);

  function updateDropTarget(next: DropTarget | null) {
    const prev = dropTargetRef.current;
    if (prev?.status === next?.status && prev?.index === next?.index) return;
    dropTargetRef.current = next;
    setDropTarget(next);
  }

  // Only columns are droppable. Prefer the column under the pointer, fall
  // back to rect intersection, and remember the last hit so a brief gap
  // between columns never drops the target.
  const lastOverId = React.useRef<string | null>(null);
  const collisionDetection: CollisionDetection = React.useCallback((args) => {
    const pointerHits = pointerWithin(args);
    const hits = pointerHits.length > 0 ? pointerHits : rectIntersection(args);
    const overId = getFirstCollision(hits, 'id');
    if (overId != null) {
      lastOverId.current = String(overId);
      return [{ id: overId }];
    }
    return lastOverId.current ? [{ id: lastOverId.current }] : [];
  }, []);

  // Index among the column's other cards: the number of those cards whose
  // vertical centre sits above the dragged card's centre. Measured from
  // layout (offsetTop), so it ignores in-flight FLIP transforms. Inserting the
  // placeholder only shifts cards *below* it, so the result is stable and
  // never flickers between two slots.
  function computeIndex(status: ApplicationStatus, draggedCenterY: number, activeId: string): number {
    const list = listNodes.current.get(status);
    if (!list) return 0;
    const listTop = list.getBoundingClientRect().top - list.scrollTop;
    const y = draggedCenterY - listTop;
    let index = 0;
    list.querySelectorAll<HTMLElement>('[data-card-id]').forEach((el) => {
      if (el.dataset.cardId === activeId) return;
      if (el.offsetTop + el.offsetHeight / 2 < y) index += 1;
    });
    return index;
  }

  function handleDragStart(event: DragStartEvent) {
    if (commitFallbackTimer.current) window.clearTimeout(commitFallbackTimer.current);
    pendingCommit.current = null;
    lastOverId.current = null;

    const id = String(event.active.id);
    const app = effectiveApps.find((a) => a.id === id);
    if (!app) return;
    const originIndex = sortByStage(effectiveApps, app.status).findIndex((a) => a.id === id);
    const height = event.active.rect.current.initial?.height ?? 120;

    setActiveDrag({ id, sourceStatus: app.status, originIndex, height });
    updateDropTarget({ status: app.status, index: originIndex });
    setLandedId(null);
    document.body.style.cursor = 'grabbing';
  }

  function handleDragMove(event: DragMoveEvent) {
    const { over, active } = event;
    if (!over || !stageStatuses.has(String(over.id))) return;
    const rect = active.rect.current.translated;
    if (!rect) return;
    const status = String(over.id) as ApplicationStatus;
    updateDropTarget({
      status,
      index: computeIndex(status, rect.top + rect.height / 2, String(active.id)),
    });
  }

  function finishDrag(updates: ReorderUpdate[], movedId: string | null) {
    pendingCommit.current = null;
    if (commitFallbackTimer.current) {
      window.clearTimeout(commitFallbackTimer.current);
      commitFallbackTimer.current = null;
    }

    if (updates.length > 0) {
      setOptimistic((prev) => {
        const next = { ...prev };
        for (const u of updates) next[u.applicationId] = u;
        return next;
      });
      void onReorder(updates).finally(() => {
        setOptimistic((prev) => {
          const next = { ...prev };
          for (const u of updates) {
            if (next[u.applicationId] === u) delete next[u.applicationId];
          }
          return next;
        });
      });
    }

    setActiveDrag(null);
    updateDropTarget(null);
    if (movedId && updates.length > 0) {
      setLandedId(movedId);
      window.setTimeout(() => setLandedId((current) => (current === movedId ? null : current)), 700);
    }
    document.body.style.cursor = '';
  }

  /**
   * Runs the commit once the drop animation has carried the card into the
   * placeholder. A fallback timer covers cases where dnd-kit skips the
   * animation (e.g. keyboard drops or reduced motion).
   */
  function scheduleCommit(commit: () => void) {
    pendingCommit.current = commit;
    commitFallbackTimer.current = window.setTimeout(() => pendingCommit.current?.(), MOTION_MS + 150);
  }

  function handleDragEnd(event: DragEndEvent) {
    lastOverId.current = null;
    const drag = activeDrag;
    const target = event.over ? dropTargetRef.current : null;

    if (!drag || !target) {
      // Dropped outside any column: glide back to where it came from.
      if (drag) updateDropTarget({ status: drag.sourceStatus, index: drag.originIndex });
      scheduleCommit(() => finishDrag([], null));
      return;
    }

    const sourceApps = sortByStage(effectiveApps, drag.sourceStatus);
    const movedApp = sourceApps.find((a) => a.id === drag.id);
    if (!movedApp) {
      scheduleCommit(() => finishDrag([], null));
      return;
    }

    const destApps = sortByStage(effectiveApps, target.status).filter((a) => a.id !== drag.id);
    destApps.splice(Math.min(target.index, destApps.length), 0, movedApp);

    const updates: ReorderUpdate[] = [];
    destApps.forEach((app, index) => {
      if (app.stageOrder !== index || app.status !== target.status) {
        updates.push({ applicationId: app.id, status: target.status, stageOrder: index });
      }
    });
    if (drag.sourceStatus !== target.status) {
      sourceApps
        .filter((a) => a.id !== drag.id)
        .forEach((app, index) => {
          if (app.stageOrder !== index) {
            updates.push({ applicationId: app.id, status: drag.sourceStatus, stageOrder: index });
          }
        });
    }

    scheduleCommit(() => finishDrag(updates, drag.id));
  }

  function handleDragCancel() {
    lastOverId.current = null;
    if (activeDrag) updateDropTarget({ status: activeDrag.sourceStatus, index: activeDrag.originIndex });
    scheduleCommit(() => finishDrag([], null));
  }

  React.useEffect(
    () => () => {
      if (commitFallbackTimer.current) window.clearTimeout(commitFallbackTimer.current);
      document.body.style.cursor = '';
    },
    [],
  );

  // Animate the lifted card straight into the placeholder slot (not back to
  // its original position, which is dnd-kit's default), then commit the move
  // so the real card appears exactly where the overlay settled.
  const dropAnimation: DropAnimation = React.useMemo(
    () => ({
      duration: MOTION_MS,
      easing: MOTION_EASING,
      keyframes: ({ transform, dragOverlay }) => {
        const placeholder = placeholderRef.current?.getBoundingClientRect();
        const overlay = dragOverlay.node.getBoundingClientRect();
        const final = placeholder
          ? {
              ...transform.initial,
              x: transform.initial.x + (placeholder.left - overlay.left),
              y: transform.initial.y + (placeholder.top - overlay.top),
              scaleX: 1,
              scaleY: 1,
            }
          : transform.final;
        return [
          { transform: CSS.Transform.toString(transform.initial) },
          { transform: CSS.Transform.toString(final) },
        ];
      },
      sideEffects: ({ dragOverlay }) => {
        const tilt = dragOverlay.node.querySelector<HTMLElement>('[data-drag-tilt]');
        if (tilt) {
          tilt.style.transition = `transform ${MOTION_MS}ms ${MOTION_EASING}, box-shadow ${MOTION_MS}ms ${MOTION_EASING}`;
          tilt.style.transform = 'none';
          tilt.style.boxShadow = '0 1px 2px rgb(15 23 42 / 0.06)';
        }
        return () => pendingCommit.current?.();
      },
    }),
    [],
  );

  return (
    <DndContext
      id="applications-kanban-board"
      sensors={canEdit ? sensors : emptySensors}
      collisionDetection={collisionDetection}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={handleDragStart}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div className="flex h-full snap-x snap-mandatory items-stretch gap-4 overflow-x-auto pb-1">
        {columns.map((col) => (
          <KanbanColumn
            key={col.status}
            status={col.status}
            label={col.label}
            apps={col.apps}
            candidates={candidates}
            jobs={jobs}
            canEdit={canEdit}
            activeDrag={activeDrag}
            dropTarget={dropTarget}
            landedId={landedId}
            registerList={registerList}
            placeholderRef={placeholderRef}
            onInspectMatch={onInspectMatch}
            onMoveStage={onMoveStage}
          />
        ))}
      </div>

      <DragOverlay dropAnimation={dropAnimation}>
        {activeApp ? (
          <div
            data-drag-tilt
            className="cursor-grabbing rounded-xl shadow-2xl shadow-slate-900/20"
            style={{ transform: 'rotate(2deg) scale(1.03)' }}
          >
            <KanbanCard
              app={activeApp}
              candidateName={
                candidates.find((c) => c.id === activeApp.candidateId)?.fullName ?? 'Candidate'
              }
              candidateTitle={
                candidates.find((c) => c.id === activeApp.candidateId)?.currentTitle ?? undefined
              }
              jobTitle={jobs.find((j) => j.id === activeApp.jobId)?.title}
              onInspectMatch={() => {}}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
