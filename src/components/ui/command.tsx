import * as React from 'react';
import {
	CommandEmpty as CmdkEmpty,
	CommandGroup as CmdkGroup,
	CommandInput as CmdkInput,
	CommandItem as CmdkItem,
	CommandList as CmdkList,
	CommandRoot,
	CommandSeparator as CmdkSeparator,
} from 'cmdk';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';

const Command = React.forwardRef<
	React.ComponentRef<typeof CommandRoot>,
	React.ComponentPropsWithoutRef<typeof CommandRoot>
>(({ className, ...props }, ref) => (
	<CommandRoot
		ref={ref}
		data-slot="command"
		className={cn('flex size-full flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground', className)}
		{...props}
	/>
));
Command.displayName = CommandRoot.displayName;

const CommandInput = React.forwardRef<
	React.ComponentRef<typeof CmdkInput>,
	React.ComponentPropsWithoutRef<typeof CmdkInput>
>(({ className, ...props }, ref) => (
	<div className="flex items-center border-b border-border px-3" cmdk-input-wrapper="">
		<Search className="mr-2 size-4 shrink-0 opacity-50" aria-hidden="true" />
		<CmdkInput
			ref={ref}
			data-slot="command-input"
			className={cn(
				'flex h-10 w-full rounded-md bg-transparent py-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
				className,
			)}
			{...props}
		/>
	</div>
));
CommandInput.displayName = CmdkInput.displayName;

const CommandList = React.forwardRef<
	React.ComponentRef<typeof CmdkList>,
	React.ComponentPropsWithoutRef<typeof CmdkList>
>(({ className, ...props }, ref) => (
	<CmdkList
		ref={ref}
		data-slot="command-list"
		className={cn('max-h-72 overflow-y-auto overflow-x-hidden', className)}
		{...props}
	/>
));
CommandList.displayName = CmdkList.displayName;

const CommandEmpty = React.forwardRef<
	React.ComponentRef<typeof CmdkEmpty>,
	React.ComponentPropsWithoutRef<typeof CmdkEmpty>
>((props, ref) => (
	<CmdkEmpty
		ref={ref}
		data-slot="command-empty"
		className="py-6 text-center text-sm text-muted-foreground"
		{...props}
	/>
));
CommandEmpty.displayName = CmdkEmpty.displayName;

const CommandGroup = React.forwardRef<
	React.ComponentRef<typeof CmdkGroup>,
	React.ComponentPropsWithoutRef<typeof CmdkGroup>
>(({ className, ...props }, ref) => (
	<CmdkGroup
		ref={ref}
		data-slot="command-group"
		className={cn(
			'overflow-hidden p-1 text-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground',
			className,
		)}
		{...props}
	/>
));
CommandGroup.displayName = CmdkGroup.displayName;

const CommandSeparator = React.forwardRef<
	React.ComponentRef<typeof CmdkSeparator>,
	React.ComponentPropsWithoutRef<typeof CmdkSeparator>
>(({ className, ...props }, ref) => (
	<CmdkSeparator ref={ref} data-slot="command-separator" className={cn('-mx-1 h-px bg-border', className)} {...props} />
));
CommandSeparator.displayName = CmdkSeparator.displayName;

const CommandItem = React.forwardRef<
	React.ComponentRef<typeof CmdkItem>,
	React.ComponentPropsWithoutRef<typeof CmdkItem>
>(({ className, ...props }, ref) => (
	<CmdkItem
		ref={ref}
		data-slot="command-item"
		className={cn(
			'relative flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
			className,
		)}
		{...props}
	/>
));
CommandItem.displayName = CmdkItem.displayName;

const CommandShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => (
	<span
		data-slot="command-shortcut"
		className={cn('ml-auto text-xs tracking-widest text-muted-foreground', className)}
		{...props}
	/>
);
CommandShortcut.displayName = 'CommandShortcut';

export {
	Command,
	CommandInput,
	CommandList,
	CommandEmpty,
	CommandGroup,
	CommandItem,
	CommandShortcut,
	CommandSeparator,
};
