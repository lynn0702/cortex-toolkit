import * as React from 'react';
import { type DialogProps } from '@radix-ui/react-dialog';
import { Command } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export interface CommandDialogProps extends DialogProps {
	title?: string;
	description?: string;
}

const CommandDialog = ({
	children,
	title = 'Command Palette',
	description = 'Search commands and navigation options.',
	...props
}: CommandDialogProps) => (
	<Dialog {...props}>
		<DialogContent className="overflow-hidden p-0">
			<DialogTitle className="sr-only">{title}</DialogTitle>
			<DialogDescription className="sr-only">{description}</DialogDescription>
			<Command className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-group]]:px-2 [&_[cmdk-input-wrapper]_svg]:size-4 [&_[cmdk-input]]:h-11 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-2.5 [&_[cmdk-item]_svg]:size-4">
				{children}
			</Command>
		</DialogContent>
	</Dialog>
);

export { CommandDialog };
