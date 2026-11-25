import type { IndicatorRule } from '@ovoproject/core';
import { ArrowDown, ArrowUp, Check, Circle, CircleDot, Flag, Minus, Star, TriangleAlert } from 'lucide-react';

/** Icon of a graphical indicator rule. */
export const IndicatorIcon = ({ icon, color }: { icon: IndicatorRule['icon']; color: string }) => {
  const cls = 'inline h-3.5 w-3.5';
  const style = { color };
  switch (icon) {
    case 'check':
      return <Check className={cls} style={style} />;
    case 'warning':
      return <TriangleAlert className={cls} style={style} />;
    case 'flag':
      return <Flag className={cls} style={style} fill={color} />;
    case 'star':
      return <Star className={cls} style={style} fill={color} />;
    case 'arrowUp':
      return <ArrowUp className={cls} style={style} />;
    case 'arrowDown':
      return <ArrowDown className={cls} style={style} />;
    case 'dash':
      return <Minus className={cls} style={style} />;
    case 'dot':
      return <CircleDot className={cls} style={style} />;
    default:
      return <Circle className={cls} style={style} fill={color} />;
  }
};
