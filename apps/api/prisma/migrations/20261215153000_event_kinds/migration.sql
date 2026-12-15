-- These invariants span both sides of the Event / EventOccurrence relation.
-- Lock the referenced rows while checking their kind, including for direct SQL writes.
CREATE FUNCTION check_occurrence_kind() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    parent_kind "EventKind";
    festival_kind "EventKind";
BEGIN
    SELECT "kind" INTO parent_kind FROM "Event" WHERE id = NEW."eventId" FOR SHARE;
    IF parent_kind <> 'DAY' AND NEW."endsAt" IS NULL THEN
        RAISE EXCEPTION 'A period requires an end time' USING ERRCODE = '23514';
    END IF;
    IF NEW."festivalId" IS NOT NULL THEN
        SELECT "kind" INTO festival_kind FROM "Event" WHERE id = NEW."festivalId" FOR SHARE;
        IF parent_kind = 'FESTIVAL' OR festival_kind <> 'FESTIVAL' THEN
            RAISE EXCEPTION 'Invalid festival program entry' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER occurrence_kind
BEFORE INSERT OR UPDATE OF "eventId", "festivalId", "endsAt" ON "EventOccurrence"
FOR EACH ROW EXECUTE FUNCTION check_occurrence_kind();

CREATE FUNCTION check_event_kind_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (
        SELECT FROM "EventOccurrence"
        WHERE ("eventId" = NEW.id AND NEW.kind <> 'DAY' AND "endsAt" IS NULL)
           OR ("eventId" = NEW.id AND NEW.kind = 'FESTIVAL' AND "festivalId" IS NOT NULL)
           OR ("festivalId" = NEW.id AND NEW.kind <> 'FESTIVAL')
    ) THEN
        RAISE EXCEPTION 'Event kind conflicts with existing occurrences' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER event_kind_change
BEFORE UPDATE OF kind ON "Event"
FOR EACH ROW WHEN (OLD.kind IS DISTINCT FROM NEW.kind)
EXECUTE FUNCTION check_event_kind_change();
