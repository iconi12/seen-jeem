import { Suspense, lazy } from 'react';
import type { PhoneValue } from './PhoneField';
import './PhoneField.css';

/**
 * رقم الجوال, fetched when a screen that has it is opened.
 *
 * The picker carries the list of every country and its number rules;
 * that is kept out of the script every visitor downloads. Until it
 * arrives the field's place is held by a box of the same size, so the
 * form does not jump.
 */

const Field = lazy(() => import('./PhoneField'));

export type { PhoneValue };

export function PhoneField(props: {
  label: string;
  value: PhoneValue;
  onChange: (next: PhoneValue) => void;
}) {
  return (
    <Suspense
      fallback={
        <>
          <span className="plabel">{props.label}</span>
          <div className="phonef phonef--loading" aria-hidden="true" />
        </>
      }
    >
      <Field {...props} />
    </Suspense>
  );
}
