import { ArrowClockwiseIcon, Button, DownloadIcon, SidePane } from '../../../shared/components/ui/index.ts';
import { reportsTexts } from '../constants/reports.texts.ts';
import type { useReportScreen } from '../hooks/useReportScreen.ts';
import type { ReportScene } from '../model/report-scene.ts';
import { toSteps } from '../model/report-steps.ts';
import './ReportSide.css';
import { StepsSkeleton } from './ReportSkeletons.tsx';
import { ReportSteps } from './ReportSteps.tsx';

const { actions, steps } = reportsTexts;

type SceneWithReport = Extract<ReportScene, { readonly report: object }>;

interface Props {
  readonly screen: ReturnType<typeof useReportScreen>;
}

/** Cómo va o cómo se generó el reporte, y lo que se puede hacer con él. Sin un reporte no hay nada que poner al lado. */
export function ReportSide({ screen }: Props) {
  const { scene } = screen;
  if (scene.kind === 'loading') {
    return (
      <SidePane label={steps.label} isAlone={false}>
        <StepsSkeleton />
      </SidePane>
    );
  }
  if (!('report' in scene)) return null;
  return (
    <SidePane label={steps.label} isAlone={false}>
      <h2 className="pane__heading">{steps.titles[scene.kind]}</h2>
      <ReportSteps steps={toSteps(scene.report)} />
      <ReportActions screen={screen} scene={scene} />
    </SidePane>
  );
}

/** Primero lo que más conviene: descargar el reporte o, si las tareas cambiaron, generar otro (FR-16). */
function ReportActions({ screen, scene }: Props & { readonly scene: SceneWithReport }) {
  const { request, download, generate, save } = screen;
  const isGenerating = scene.kind === 'generating' || request.isPending;
  const isUpToDate = scene.kind === 'ready' && scene.report.changedTasks === 0;
  // Con su clave cada botón sigue siendo el mismo al cambiar el reporte, y no se pierde el foco.
  const generateButton = (
    <Button
      key="generate"
      variant={isUpToDate ? 'light' : 'primary'}
      icon={<ArrowClockwiseIcon />}
      isBusy={isGenerating}
      onClick={generate}
    >
      {isGenerating ? actions.generating : actions.generate[scene.kind]}
    </Button>
  );
  const downloadButton = scene.kind === 'ready' && (
    <Button
      key="download"
      variant={isUpToDate ? 'primary' : 'light'}
      icon={<DownloadIcon />}
      isBusy={download.isPending}
      onClick={() => {
        save(scene.report.id);
      }}
    >
      {download.isPending ? actions.downloading : actions.download}
    </Button>
  );
  return (
    <div className="report-actions">
      {isUpToDate ? [downloadButton, generateButton] : [generateButton, downloadButton]}
    </div>
  );
}
