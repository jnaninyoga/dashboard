import { LoadingScreen, SkeletonDataTable, SkeletonLine, SkeletonPageHeader } from "@/components/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

// The messages page (app/(dashboard)/messages/page.tsx): the heading with New
// message, then her messages as a table, or as cards on a phone.
export default function Loading() {
	return (
		<LoadingScreen label="Loading messages">
			<SkeletonPageHeader title="w-40 md:w-48" description={["w-80"]} action="w-full rounded-xl md:w-40" />
			<SkeletonDataTable
				rows={5}
				columns={[
					{
						head: "w-20",
						className: "w-full max-w-0",
						cell: (
							<div className="grid gap-1">
								<SkeletonLine className="w-3/4 py-0.5" />
								<SkeletonLine className="w-56 text-sm" />
							</div>
						),
					},
					{ head: "w-14", className: "px-5", cell: <Skeleton className="h-7 w-20 rounded-full" /> },
					{ head: "w-16", className: "px-5", cell: <SkeletonLine className="w-24" /> },
				]}
				card={
					<div className="grid gap-2.5">
						<div className="flex items-center justify-between gap-3">
							<Skeleton className="h-7 w-20 rounded-full" />
							<SkeletonLine className="w-24 text-sm" />
						</div>
						<div>
							<SkeletonLine className="leading-7" />
							<SkeletonLine className="w-1/2 leading-7" />
						</div>
						<SkeletonLine className="w-48 text-sm" />
					</div>
				}
			/>
		</LoadingScreen>
	);
}
