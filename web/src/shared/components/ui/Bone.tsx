import './Bone.css';

interface Props {
  /** La clase de su forma, si no es un renglón de texto. */
  readonly shape?: string;
  readonly width?: string;
}

/** Un trozo de la silueta de lo que todavía no llega. */
export function Bone({ shape, width }: Props) {
  return <span className={shape === undefined ? 'bone' : `bone ${shape}`} style={{ width }} />;
}
