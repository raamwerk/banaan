import { Directive } from '@angular/core';

/** Projected into a field: a button beside the control (e.g. "generate", "remove"). */
@Directive({ selector: '[bnFieldAction]' })
export class FieldAction {}

/** Projected into a text field: a button inside the end of the control (e.g. "filter"). */
@Directive({ selector: '[bnFieldSuffix]' })
export class FieldSuffix {}
