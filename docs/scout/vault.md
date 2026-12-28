

<style>
.markdown-body table {min-width: 100%;width: 100%;display: table;}
thead {min-width: 100%;width: 100%;}
th {min-width: 60%;width: 60%;}
th:last-child {min-width: 20%;width: 20%;}
th:first-child {min-width: 20%;width: 20%;}
</style>



# Scout Report - Xavier_vault - 2026-12-28

## Summary

| <span style="color:green">Crate</span> | <span style="color:green">Status</span> | <span style="color:green">Critical</span> | <span style="color:green">Medium</span> | <span style="color:green">Minor</span> | <span style="color:green">Enhancement</span> | 
| - | - | - | - | - | - | 
| xavier_vault | Analyzed | 52 | 9 | 0 | 17 | 


Issues found:



- [Unsafe Map Get](#unsafe-map-get) (1 results) (Medium)

- [Dos Unexpected Revert With Storage](#dos-unexpected-revert-with-storage) (2 results) (Medium)

- [Dynamic Storage](#dynamic-storage) (1 results) (Medium)

- [Front Running](#front-running) (2 results) (Medium)

- [Unsafe Unwrap](#unsafe-unwrap) (2 results) (Medium)

- [Integer Overflow Or Underflow](#integer-overflow-or-underflow) (52 results) (Critical)

- [Soroban Version](#soroban-version) (18 results) (Enhancement)



## Authorization



### Unsafe Map Get

**Impact:** Medium

**Issue:** Unsafe access on Map, method could panic.

**Description:** This vulnerability class pertains to the inappropriate usage of the get method for Map in soroban

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/unsafe-map-get)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 17 | contracts | [lib.rs:372:18 - 372:45](contracts/vault/src/lib.rs) |



## DoS



### Dos Unexpected Revert With Storage

**Impact:** Medium

**Issue:** This storage (vector or map) operation is called without access control

**Description:**  It occurs by preventing transactions by other users from being successfully executed forcing the blockchain state to revert to its original state.

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/dos-unexpected-revert-with-storage)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 15 | contracts | [lib.rs:356:13 - 356:16](contracts/vault/src/lib.rs) |
| 59 | contracts | [lib.rs:962:19 - 962:28](contracts/vault/src/lib.rs) |



## Resource Management



### Dynamic Storage

**Impact:** Medium

**Issue:** Using dynamic types in instance or persistent storage can lead to unnecessary growth or storage-related vulnerabilities.

**Description:** Using dynamic types in instance or persistent storage can lead to unnecessary growth or storage-related vulnerabilities.

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/dynamic-storage)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 41 | contracts | [lib.rs:700:9 - 700:59](contracts/vault/src/lib.rs) |



## MEV



### Front Running

**Impact:** Medium

**Issue:** The transferred amount should be checked against a minimum to prevent front-running

**Description:** This lint checks for potential front-running vulnerabilities in token transfers

[**Learn More**](Consider implementing a minimum amount check before the transfer)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 45 | contracts | [lib.rs:748:9 - 748:97](contracts/vault/src/lib.rs) |
| 47 | contracts | [lib.rs:786:9 - 786:97](contracts/vault/src/lib.rs) |



## Error Handling



### Unsafe Unwrap

**Impact:** Medium

**Issue:** Unsafe usage of `unwrap`

**Description:** This vulnerability class pertains to the inappropriate usage of the unwrap method in Rust, which is commonly employed for error handling. The unwrap method retrieves the inner value of an Option or Result, but if an error or None occurs, it triggers a panic and crashes the program.    

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/rust/unsafe-unwrap)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 1 | contracts | [lib.rs:237:5 - 237:56](contracts/vault/src/lib.rs) |
| 2 | contracts | [lib.rs:240:5 - 240:55](contracts/vault/src/lib.rs) |



## Arithmetic



### Integer Overflow Or Underflow

**Impact:** Critical

**Issue:** Potential for integer arithmetic overflow/underflow. Consider checked, wrapping or saturating arithmetic.

**Description:** An overflow/underflow is typically caught and generates an error. When it is not caught, the operation will result in an inexact result which could lead to serious problems.

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/integer-overflow-or-underflow)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 3 | contracts | [lib.rs:270:5 - 270:100](contracts/vault/src/lib.rs) |
| 4 | contracts | [lib.rs:274:5 - 274:99](contracts/vault/src/lib.rs) |
| 5 | contracts | [lib.rs:296:13 - 296:88](contracts/vault/src/lib.rs) |
| 6 | contracts | [lib.rs:298:13 - 298:66](contracts/vault/src/lib.rs) |
| 7 | contracts | [lib.rs:302:5 - 302:45](contracts/vault/src/lib.rs) |
| 8 | contracts | [lib.rs:315:5 - 315:57](contracts/vault/src/lib.rs) |
| 9 | contracts | [lib.rs:321:15 - 321:66](contracts/vault/src/lib.rs) |
| 10 | contracts | [lib.rs:322:5 - 322:82](contracts/vault/src/lib.rs) |
| 11 | contracts | [lib.rs:330:38 - 330:64](contracts/vault/src/lib.rs) |
| 12 | contracts | [lib.rs:335:13 - 335:97](contracts/vault/src/lib.rs) |
| 13 | contracts | [lib.rs:352:12 - 352:33](contracts/vault/src/lib.rs) |
| 14 | contracts | [lib.rs:355:9 - 355:23](contracts/vault/src/lib.rs) |
| 16 | contracts | [lib.rs:374:46 - 374:72](contracts/vault/src/lib.rs) |
| 18 | contracts | [lib.rs:430:17 - 430:44](contracts/vault/src/lib.rs) |
| 19 | contracts | [lib.rs:445:68 - 445:96](contracts/vault/src/lib.rs) |
| 20 | contracts | [lib.rs:464:20 - 464:47](contracts/vault/src/lib.rs) |
| 21 | contracts | [lib.rs:465:17 - 465:35](contracts/vault/src/lib.rs) |
| 22 | contracts | [lib.rs:474:49 - 474:64](contracts/vault/src/lib.rs) |
| 23 | contracts | [lib.rs:475:47 - 475:83](contracts/vault/src/lib.rs) |
| 24 | contracts | [lib.rs:519:20 - 519:103](contracts/vault/src/lib.rs) |
| 25 | contracts | [lib.rs:519:20 - 519:60](contracts/vault/src/lib.rs) |
| 26 | contracts | [lib.rs:519:70 - 519:96](contracts/vault/src/lib.rs) |
| 27 | contracts | [lib.rs:521:16 - 521:115](contracts/vault/src/lib.rs) |
| 28 | contracts | [lib.rs:521:29 - 521:55](contracts/vault/src/lib.rs) |
| 29 | contracts | [lib.rs:521:93 - 521:107](contracts/vault/src/lib.rs) |
| 30 | contracts | [lib.rs:531:66 - 531:94](contracts/vault/src/lib.rs) |
| 31 | contracts | [lib.rs:547:17 - 547:52](contracts/vault/src/lib.rs) |
| 32 | contracts | [lib.rs:550:56 - 550:71](contracts/vault/src/lib.rs) |
| 33 | contracts | [lib.rs:550:102 - 550:117](contracts/vault/src/lib.rs) |
| 34 | contracts | [lib.rs:552:5 - 552:31](contracts/vault/src/lib.rs) |
| 35 | contracts | [lib.rs:496:59 - 496:100](contracts/vault/src/lib.rs) |
| 36 | contracts | [lib.rs:511:20 - 511:81](contracts/vault/src/lib.rs) |
| 37 | contracts | [lib.rs:556:20 - 556:84](contracts/vault/src/lib.rs) |
| 38 | contracts | [lib.rs:651:51 - 651:64](contracts/vault/src/lib.rs) |
| 39 | contracts | [lib.rs:652:53 - 652:94](contracts/vault/src/lib.rs) |
| 40 | contracts | [lib.rs:663:53 - 663:70](contracts/vault/src/lib.rs) |
| 42 | contracts | [lib.rs:722:44 - 722:59](contracts/vault/src/lib.rs) |
| 43 | contracts | [lib.rs:722:61 - 722:74](contracts/vault/src/lib.rs) |
| 44 | contracts | [lib.rs:728:26 - 728:40](contracts/vault/src/lib.rs) |
| 46 | contracts | [lib.rs:747:26 - 747:40](contracts/vault/src/lib.rs) |
| 48 | contracts | [lib.rs:775:13 - 775:72](contracts/vault/src/lib.rs) |
| 49 | contracts | [lib.rs:785:26 - 785:40](contracts/vault/src/lib.rs) |
| 50 | contracts | [lib.rs:805:23 - 805:89](contracts/vault/src/lib.rs) |
| 51 | contracts | [lib.rs:816:26 - 816:67](contracts/vault/src/lib.rs) |
| 52 | contracts | [lib.rs:874:16 - 874:33](contracts/vault/src/lib.rs) |
| 53 | contracts | [lib.rs:879:25 - 879:87](contracts/vault/src/lib.rs) |
| 54 | contracts | [lib.rs:880:28 - 880:79](contracts/vault/src/lib.rs) |
| 55 | contracts | [lib.rs:923:20 - 923:77](contracts/vault/src/lib.rs) |
| 56 | contracts | [lib.rs:929:9 - 929:24](contracts/vault/src/lib.rs) |
| 57 | contracts | [lib.rs:979:40 - 979:53](contracts/vault/src/lib.rs) |
| 58 | contracts | [lib.rs:979:67 - 979:82](contracts/vault/src/lib.rs) |
| 60 | contracts | [lib.rs:960:56 - 960:77](contracts/vault/src/lib.rs) |



## Best Practices



### Soroban Version

**Impact:** Enhancement

**Issue:** Use the latest version of Soroban

**Description:** Using a older version of Soroban can be dangerous, as it may have bugs or security issues. Use the latest version available.

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/soroban-version)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 0 | contracts | [lib.rs:1:1 - 1:1](contracts/vault/src/lib.rs) |


### Avoid Vec Map Input

**Impact:** Medium

**Issue:** Avoid accepting soroban_sdk::Vec or Map parameters without validating their contents.

**Description:** Soroban Vec and Map<K, V> parameters arrive as raw Val values. Validate or normalize every element before storing or reusing them so a bad conversion does not halt contract execution.

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/avoid-vec-map-input)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 61 | contracts | [lib.rs:762:9 - 762:36](contracts/vault/src/lib.rs) |


### Storage Change Events

**Impact:** Enhancement

**Issue:** Consider emiting an event when storage is modified

**Description:** Emiting an event when storage changes is a good practice to make the contracts more transparent and usable to its clients and observers

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/storage-change-events)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 62 | contracts | [lib.rs:655:5 - 655:51](contracts/vault/src/lib.rs) |
| 63 | contracts | [lib.rs:690:5 - 690:65](contracts/vault/src/lib.rs) |
| 64 | contracts | [lib.rs:709:5 - 709:84](contracts/vault/src/lib.rs) |
| 65 | contracts | [lib.rs:734:5 - 734:85](contracts/vault/src/lib.rs) |
| 66 | contracts | [lib.rs:895:5 - 895:107](contracts/vault/src/lib.rs) |
| 67 | contracts | [lib.rs:792:5 - 792:70](contracts/vault/src/lib.rs) |
| 68 | contracts | [lib.rs:757:5 - 763:14](contracts/vault/src/lib.rs) |
| 69 | contracts | [lib.rs:908:5 - 908:45](contracts/vault/src/lib.rs) |
| 70 | contracts | [lib.rs:848:5 - 848:103](contracts/vault/src/lib.rs) |
| 71 | contracts | [lib.rs:681:5 - 681:65](contracts/vault/src/lib.rs) |
| 72 | contracts | [lib.rs:935:5 - 935:44](contracts/vault/src/lib.rs) |
| 73 | contracts | [lib.rs:643:5 - 643:62](contracts/vault/src/lib.rs) |
| 74 | contracts | [lib.rs:825:5 - 825:57](contracts/vault/src/lib.rs) |
| 75 | contracts | [lib.rs:703:5 - 703:43](contracts/vault/src/lib.rs) |
| 76 | contracts | [lib.rs:836:5 - 836:53](contracts/vault/src/lib.rs) |
| 77 | contracts | [lib.rs:944:5 - 944:29](contracts/vault/src/lib.rs) |


