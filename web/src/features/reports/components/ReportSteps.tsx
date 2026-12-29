import type { ReactNode } from 'react';
import {
  CheckCircleIcon,
  CircleDashedIcon,
  SpinnerIcon,
  WarningCircleIcon,
} from '../../../shared/components/ui/index.ts';
import { reportsTexts } from '../constants/reports.texts.ts';
import type { ReportStep } from '../model/report-steps.ts';
import { formatClock } from '../utils/format-clock.ts';
import './ReportSteps.css';

const texts = reportsTexts.steps;

type Mark = keyof typeof texts.marks;

const MARKS: Readonly<Record<ReportStep['kind'], Mark>> = {
  requested: 'done',
  calculating: 'now',
  calculated: 'done',
  'not-calculated': 'failed',
  ready: 'done',
  'not-ready': 'next',
};

const ICONS: Readonly<Record<Mark, ReactNode>> = {
  done: <CheckCircleIcon />,
  now: <SpinnerIcon className="spin" />,
  failed: <WarningCircleIcon />,
  next: <CircleDashedIcon />,
};

/** El camino de un reporte, con la hora de cada paso (FR-13). */
export function ReportSteps({ steps }: { readonly steps: readonly ReportStep[] }) {
  return (
    <ol className="report-steps">
      {steps.map((step) => {
        const mark = MARKS[step.kind];
        const note = describeNote(step);
        return (
          <li key={step.kind} className={`report-step report-step--${mark}`}>
            {ICONS[mark]}
            <p className="report-step__name">
              <span className="visually-hidden">{texts.marks[mark]}: </span>
              {texts.names[step.kind]}
              {note !== undefined && <small className="report-step__note">{note}</small>}
            </p>
            {'at' in step && (
              <time className="report-step__time" dateTime={step.at.toISOString()}>
                {formatClock(step.at)}
              </time>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function describeNote(step: ReportStep): string | undefined {
  if (step.kind === 'calculated') return texts.reviewedTasks(step.reviewedTasks);
  if (step.kind !== 'not-calculated' || step.unansweredSeconds === undefined) return undefined;
  return texts.unanswered(step.unansweredSeconds);
}
