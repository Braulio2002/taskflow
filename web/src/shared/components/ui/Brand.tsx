import { sharedTexts } from '../../constants/shared.texts.ts';
import './Brand.css';
import { CheckFatIcon } from './icons.ts';

export function Brand() {
  return (
    <p className="brand">
      <CheckFatIcon />
      <span className="brand__name">{sharedTexts.brand}</span>
    </p>
  );
}
