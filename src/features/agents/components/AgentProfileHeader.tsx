"use client";

import type { Agent, UserProfile } from "@/types";
import { Card, CardBody } from "@/components";
import { useAgencyProfile } from "@/features/agencies/hooks";
import { AgencyBadge } from "@/features/agencies/components";
import { TimelineHeader } from "@/features/agencies/components/MembershipHistoryList";
import { isVerifiedUserProfile } from "@/features/agents/lib/verification";

interface AgentProfileHeaderProps {
  agent: Agent;
  user?: UserProfile | null;
}

export function AgentProfileHeader({ agent, user }: AgentProfileHeaderProps) {
  const agencyQuery = useAgencyProfile(agent.agency_id ?? "");
  const fullName =
    [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim() ||
    agent.company_name ||
    "Listing agent";

  return (
    <Card>
      <CardBody className="space-y-4 p-6">
        <TimelineHeader
          entity="person"
          layout="hero"
          name={fullName}
          personVerified={isVerifiedUserProfile(user)}
          qualifiers={[agent.specialization ?? "Real estate agent"]}
        />

        {agent.bio ? (
          <p className="max-w-3xl text-sm leading-6 text-gray-600 dark:text-gray-300">
            {agent.bio}
          </p>
        ) : null}

        <div className="grid gap-3 text-sm text-gray-600 dark:text-gray-300 sm:grid-cols-2">
          {user?.email ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Email
              </p>
              <p className="mt-1 font-medium text-gray-900 dark:text-white">
                {user.email}
              </p>
            </div>
          ) : null}
          {user?.phone_number ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Phone
              </p>
              <p className="mt-1 font-medium text-gray-900 dark:text-white">
                {user.phone_number}
              </p>
            </div>
          ) : null}
          {agent.years_experience != null ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Experience
              </p>
              <p className="mt-1 font-medium text-gray-900 dark:text-white">
                {agent.years_experience} years
              </p>
            </div>
          ) : null}
          {agent.license_number ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                License
              </p>
              <p className="mt-1 font-medium text-gray-900 dark:text-white">
                {agent.license_number}
              </p>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Active-agency badges (lead ruling: relationships, not role
              words). Single-affiliation fallback until the profile
              endpoint serves active memberships (backend question open):
              then this maps the served list. */}
          {agent.agency_id
            ? [{ agency_id: agent.agency_id, name: agencyQuery.data?.name ?? "View affiliated agency" }].map(
                (agency) => (
                  <AgencyBadge key={agency.agency_id} agencyId={agency.agency_id} name={agency.name} />
                ),
              )
            : null}
          {agent.website ? (
            <a
              href={agent.website}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              Visit website
            </a>
          ) : null}
        </div>
      </CardBody>
    </Card>
  );
}
