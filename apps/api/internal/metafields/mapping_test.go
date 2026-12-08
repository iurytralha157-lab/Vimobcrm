package metafields

import (
	"reflect"
	"testing"
)

func TestResolveConflictsAgainstIntegrationDefaults(t *testing.T) {
	integration := map[string]string{" Full_Name ": "NAME", "misc": "custom"}
	form := map[string]string{"visit_answer": "Name", "question": "custom"}
	targets, conflicts := Resolve(integration, form)
	if targets["full_name"] != "name" || targets["question"] != "custom" ||
		!reflect.DeepEqual(conflicts, []Conflict{{Target: "name", Fields: []string{"full_name", "visit_answer"}}}) {
		t.Fatalf("effective targets=%v, conflicts=%v", targets, conflicts)
	}
	form["FULL_NAME"] = ""
	targets, conflicts = Resolve(integration, form)
	if targets["full_name"] != "_ignore" || targets["visit_answer"] != "name" || len(conflicts) != 0 {
		t.Fatalf("explicit ignore failed to override an inherited source: %v, %v", targets, conflicts)
	}
}

func TestResolveRejectsConflictingAliasesWithoutChoosingARule(t *testing.T) {
	input := map[string]string{" Full_Name": "name", "FULL_NAME": "email", "full_name": "email"}
	for i := 0; i < 10; i++ {
		targets, conflicts := Resolve(nil, input)
		if targets["full_name"] != "_ignore" || !reflect.DeepEqual(conflicts, []Conflict{
			{Target: "source", Fields: []string{" Full_Name", "FULL_NAME", "full_name"}},
		}) {
			t.Fatalf("case conflict selected a rule: %v, %v", targets, conflicts)
		}
	}
}
